import {readAdaptiveOverviewCacheSnapshot,writeAdaptiveOverviewCache} from '../adaptive-overview-cache.js';
import {setIllustration} from '../aisy-illustrations.js';
import {
  advanceAdaptiveBreak,
  beginAdaptiveBlock,
  finishAdaptiveSession,
  loadAdaptiveSessionRuntime,
  resumeAdaptiveExecution,
} from '../adaptive-session-loader.js';
import {createTodayDiagnosticDeferral,launchTodayWritingDraft,projectToday} from '../modules/today.js';
import {writingDraftRows} from '../writing-history-view.js';
import {EGE_MOCK_PUBLIC_FORM_FINGERPRINT,EGE_MOCK_PUBLIC_FORM_ID,EGE_MOCK_PUBLIC_FORM_REVISION} from '../ege-mock-catalog-contract.js';
import {egeMockLocalContinuation} from '../ege-mock-written-continuation.js';
import {cur,nav,navigateTopLevel,registerRouteHook} from '../router.js';
import {
  S,
  W37,
  W38,
  apiCanUseOfflineFallback,
  apiGet,
  apiIsAuthorityFailure,
  apiMessage,
  apiPost,
  apiPostIdempotent,
  apiResponseOwner,
  currentDisplayName,
  currentOwnerBinding,
  invalidateLearningAuthority,
  profileModule,
  recheckLearningAccess,
  registerAuthorityReset,
  save,
  verifyLearningAccessForLaunch,
} from '../app.js';

const diagnosticDeferral=createTodayDiagnosticDeferral(()=>sessionStorage);
const TODAY_LOAD_TIMEOUT_MS=8_000;
let todayAuthority=null;
let todayToken=0;
let selectedMinutes=null;
let quickDurationOwner=null;
let todayData=null;
let todayView=null;
let pendingStart=null;
let todayLoadController=null;
let startInFlight=false;
let actionNotice='';
let animationRevision=0;
let announcementRevision=0;

function ownerAuthority(){
  const binding=currentOwnerBinding();
  if(!binding)return null;
  const generation=window.EasyBoostSync?.ownerBoundGeneration?.(binding.username);
  return Number.isSafeInteger(generation)&&generation===binding.generation
    ?{owner:binding.username,ownerGeneration:generation}:null;
}
function sameOwner(left,right){return Boolean(left&&right&&left.owner===right.owner&&left.ownerGeneration===right.ownerGeneration)}
function beginTodayView(){todayLoadController?.abort();todayLoadController=null;const authority=ownerAuthority();todayToken+=1;todayAuthority=authority?{...authority}:null;return authority?Object.freeze({...authority,token:todayToken}):null}
function todayAuthorityCurrent(authority){return Boolean(authority&&authority.token===todayToken&&sameOwner(authority,todayAuthority)&&sameOwner(authority,ownerAuthority()))}
function commitToday(authority,commit){if(!todayAuthorityCurrent(authority))return false;commit();return true}
function expectedOwnerHeaders(authority){return{headers:{'X-EasyBoost-Expected-Owner':authority.owner}}}
function expectedOwnerHeader(authority){return{'X-EasyBoost-Expected-Owner':authority.owner}}
function diagnosticDeferred(authority){return diagnosticDeferral.read(authority)}
function setDiagnosticDeferred(authority,deferred){
  if(!todayAuthorityCurrent(authority))return false;
  diagnosticDeferral.set(authority,deferred);
  return true;
}
function idempotencyKey(){return globalThis.crypto&&typeof globalThis.crypto.randomUUID==='function'
  ?globalThis.crypto.randomUUID():'today-session-'+Date.now().toString(36)+'-'+Math.random().toString(36).slice(2)}

function ownerChangedError(){return Object.assign(new Error('Today owner changed'),{code:'OWNER_CHANGED',status:409})}
async function ownedRequest(request,authority,{optional=false}={}){
  if(!todayAuthorityCurrent(authority))throw ownerChangedError();
  try{
    const payload=await request();
    if(apiResponseOwner(payload)!==authority.owner||!todayAuthorityCurrent(authority))throw ownerChangedError();
    return payload;
  }catch(error){if(optional&&Number(error?.status)===404)return null;throw error}
}
function ownedGet(path,authority,{optional=false,signal}={}){
  const requestOptions=expectedOwnerHeaders(authority);if(signal)requestOptions.signal=signal;
  if(path.startsWith('/api/v1/ege-mocks/'))requestOptions.headers['X-EasyBoost-Speaking-Feedback']='text-estimate-v1';
  return ownedRequest(function(){return apiGet(path,requestOptions)},authority,{optional});
}
function ownedPost(path,body,authority){
  return ownedRequest(function(){return apiPost(path,body,expectedOwnerHeader(authority))},authority);
}
function ownedPostIdempotent(path,body,key,authority){
  return ownedRequest(function(){return apiPostIdempotent(path,body,key,expectedOwnerHeader(authority))},authority);
}

function text(id,value){const node=document.getElementById(id);if(node)node.textContent=value==null?'':String(value)}
function mountTodayComposition(){
  const ready=document.getElementById('today-ready');
  if(!ready||ready.dataset.composition==='page-edge')return;
  ready.dataset.composition='page-edge';
  const figure=document.querySelector('.today-asya__figure');
  if(figure)ready.appendChild(figure);
  document.querySelector('.today__eyebrow')?.remove();
  document.querySelector('.today-state .today-plan__label')?.remove();
  document.querySelector('.today-diagnostic__label')?.remove();
  document.getElementById('today-recommendation-label')?.classList.add('aisy-visually-hidden');
  const followthrough=document.createElement('div');
  followthrough.id='today-followthrough';followthrough.className='today-followthrough';followthrough.hidden=true;
  const route=document.getElementById('today-route');
  const guidance=document.getElementById('today-route-guidance');
  if(route)followthrough.appendChild(route);
  if(guidance)followthrough.appendChild(guidance);
  document.getElementById('today-choose-practice')?.after(followthrough);
}
function renderTodayIllustration(status,view){
  mountTodayComposition();
  const figure=document.querySelector('.today-asya__figure');
  const action=view?.recommendation?.action?.kind;
  const artParent=status==='ready'?document.querySelector('.today-asya'):document.getElementById('today-ready');
  if(figure&&artParent&&figure.parentElement!==artParent)artParent.appendChild(figure);
  const scene=status==='loading'?'thinking':status==='access'?'access':status==='empty'?'route-guide'
    :status!=='ready'?'recovery':startInFlight?'thinking':action==='open-exam'?'exam-ready'
      :['continue-adaptive-session','continue-writing-draft'].includes(action)?'return-book'
        :view.source==='offline'?'recovery':action==='quick-practice'?'words':'route-guide';
  if(figure&&figure.dataset.todayScene!==scene){
    setIllustration(figure,scene,{size:'hero',eager:true,className:'today-asya__art'});
    figure.dataset.todayScene=scene;
  }
  if(figure)figure.dataset.presentation=status;
  const followthrough=document.getElementById('today-followthrough');
  if(followthrough)followthrough.hidden=status!=='ready';
}
function renderDiagnosticIllustration(diagnostic,view){
  let host=diagnostic.querySelector('.today-diagnostic__art');
  const scene=['deferred','expired'].includes(view.diagnostic.state)?'return-book':view.diagnostic.state==='offline'?'recovery':null;
  diagnostic.dataset.hasArt=String(Boolean(scene));
  if(!scene){if(host)host.hidden=true;return}
  if(!host){host=document.createElement('div');host.className='today-diagnostic__art';host.setAttribute('aria-hidden','true');diagnostic.appendChild(host)}
  host.hidden=false;
  if(host.dataset.todayScene!==scene){setIllustration(host,scene,{size:'small'});host.dataset.todayScene=scene}
}
function announce(message){
  const live=document.getElementById('today-live');if(!live)return;
  const revision=++announcementRevision;live.textContent='';
  requestAnimationFrame(function(){if(live.isConnected&&revision===announcementRevision)live.textContent=message})
}
function transitionHero(status,busy=false){
  const hero=document.getElementById('today-hero');const ready=document.getElementById('today-ready');
  if(!hero||!ready)return false;
  const changed=hero.dataset.state!==status;
  hero.dataset.state=status;ready.dataset.state=status;hero.setAttribute('aria-busy',String(busy));
  if(status==='loading')hero.dataset.skeleton='';else delete hero.dataset.skeleton;
  if(changed){hero.classList.remove('is-settling');const revision=++animationRevision;
    requestAnimationFrame(function(){if(hero.isConnected&&hero.dataset.state===status&&revision===animationRevision)hero.classList.add('is-settling')})}
  return changed
}
function configurePrimary({label,kind='',disabled=false,busy=false}){
  const primary=document.getElementById('today-primary');if(!primary)return;
  primary.textContent=label;primary.dataset.action=kind;primary.disabled=disabled;
  if(busy)primary.setAttribute('aria-busy','true');else primary.removeAttribute('aria-busy')
}
function currentInput(status='ready',extra={}){return{
  status,
  now:Date.now(),
  timeZone:Intl.DateTimeFormat().resolvedOptions().timeZone,
  displayName:currentDisplayName,
  selectedMinutes,
  preferences:S?.learnerPreferences,
  localProgress:S,
  writingDraft:todayAuthorityCurrent({...todayAuthority,token:todayToken})?currentWritingDraft():null,
  overview:todayData?.overview||null,
  session:todayData?.session||null,
  execution:todayData?.execution||null,
  diagnostic:todayData?.diagnostic||null,
  exam:todayData?.exam||null,
  preview:todayData?.preview||null,
  diagnosticDeferred:todayAuthority?diagnosticDeferred(todayAuthority):false,
  source:todayData?.source||'online',
  ...extra,
}}

function currentWritingDraft(){
  const drafts=writingDraftRows(S,{37:W37,38:W38});
  const task=S?.writingTaskType===38?38:37;
  const key='d'+task+'_'+(task===37?S?.wIdx37||0:S?.wIdx38||0);
  return drafts.find(draft=>draft.key===key)||null;
}

function renderState(status,description=''){
  const view=projectToday(currentInput(status));todayView=view;
  renderTodayIllustration(status,view);
  const state=document.getElementById('today-state');const content=document.getElementById('today-content');
  const support=document.getElementById('today-support');if(!state||!content||!support)return;
  const loading=status==='loading';const changed=transitionHero(status,loading);
  state.hidden=false;content.hidden=true;support.hidden=true;
  text('today-title',view.greeting);text('today-context',view.context);
  text('today-state-title',view.state.title);text('today-state-message',description||view.state.message);
  const pulse=state.querySelector('.today-state__pulse');if(pulse)pulse.hidden=status!=='loading';
  actionNotice='';text('today-action-notice','');
  configurePrimary({
    label:loading?'Собираем маршрут':view.state.recovery.label,
    kind:loading?'':view.state.recovery.kind,
    disabled:loading,
    busy:loading,
  });
  if(changed)announce(description||view.state.title+'. '+view.state.message)
}

function persistDuration(minutes){
  if(minutes===10||!S)return;
  const current=profileModule.studyPreferences(S.learnerPreferences);
  const next=profileModule.createStudyPreferences(current.schoolGrade,minutes);
  if(!next)return;
  S.learnerPreferences=next;save({queueNow:true});
}
function selectDuration(minutes,{focus=false}={}){
  if(startInFlight)return;
  selectedMinutes=minutes;
  quickDurationOwner=minutes===10?todayAuthority:null;
  if(pendingStart?.minutes!==minutes)pendingStart=null;
  persistDuration(minutes);
  void loadTodayPreview();
  if(focus)document.querySelector(`#today-duration-options [data-minutes="${minutes}"]`)?.focus();
}
function durationKeydown(event){
  const choices=todayView?.duration?.choices||[];const current=Number(event.currentTarget.dataset.minutes);const index=choices.indexOf(current);
  let next=null;
  if(['ArrowRight','ArrowDown'].includes(event.key))next=choices[(index+1)%choices.length];
  if(['ArrowLeft','ArrowUp'].includes(event.key))next=choices[(index-1+choices.length)%choices.length];
  if(event.key==='Home')next=choices[0];if(event.key==='End')next=choices.at(-1);
  if(next==null)return;event.preventDefault();selectDuration(next,{focus:true});
}
function renderDurations(view){
  const section=document.getElementById('today-duration');if(section)section.hidden=view.duration.visible===false;
  const root=document.getElementById('today-duration-options');if(!root)return;
  const signature=view.duration.choices.join(',');
  if(root.dataset.choices!==signature){root.dataset.choices=signature;root.replaceChildren(...view.duration.choices.map(function(minutes){
    const button=document.createElement('button');button.type='button';button.className='today-duration__option';button.setAttribute('role','radio');
    button.setAttribute('aria-label',minutes+' минут');button.dataset.minutes=String(minutes);
    const value=document.createElement('strong');value.textContent=String(minutes);
    const unit=document.createElement('span');unit.textContent='мин';button.append(value,unit);
    button.addEventListener('click',function(){selectDuration(minutes)});button.addEventListener('keydown',durationKeydown);return button;
  }))}
  Array.from(root.children).forEach(function(button){const selected=Number(button.dataset.minutes)===view.duration.selected;button.setAttribute('aria-checked',String(selected));button.tabIndex=selected?0:-1;button.disabled=startInFlight});
  text('today-duration-help',view.duration.help);
}
function rhythmLabel(view){return view.rhythm.streakDays>0?view.rhythm.streakDays+' дн. подряд':'Начало ритма'}
function rhythmDetail(view){const today=view.rhythm.todayMinutes+' мин сегодня';return view.rhythm.weeklyTargetMinutes>0?today+' · цель '+view.rhythm.weeklyTargetMinutes+' мин/нед.':today}
function renderRoute(view){
  const route=document.getElementById('today-route');const list=document.getElementById('today-route-steps');
  if(!route||!list)return;
  text('today-route-label',view.route.label);route.setAttribute('aria-label',view.route.label);
  route.hidden=!view.route.steps.length;
  const guidance=document.getElementById('today-route-guidance');if(guidance){guidance.hidden=!view.route.guidance;guidance.textContent=view.route.guidance||''}
  list.replaceChildren(...view.route.steps.map(function(step){
    const item=document.createElement('li');item.className='today-route__step';item.dataset.state=step.state;
    if(step.state==='current')item.setAttribute('aria-current','step');
    const marker=document.createElement('span');marker.className='today-route__marker';marker.setAttribute('aria-hidden','true');marker.textContent=step.state==='complete'?'✓':String(step.position);
    const copy=document.createElement('div');copy.className='today-route__copy';
    const label=document.createElement('strong');label.textContent=step.label;
    const detail=document.createElement('small');detail.textContent=step.detail;
    copy.append(label,detail);item.append(marker,copy);return item
  }))
}

function renderReady(){
  if(!todayData)return;
  const view=projectToday(currentInput());todayView=view;
  if(view.status!=='ready'){renderState(view.status);return}
  const state=document.getElementById('today-state');const content=document.getElementById('today-content');const support=document.getElementById('today-support');if(!state||!content||!support)return;
  const presentation=view.recommendation.action.kind==='open-exam'?'exam':view.source==='offline'?'offline':['continue-adaptive-session','continue-writing-draft'].includes(view.recommendation.action.kind)?'resume':'ready';
  const changed=transitionHero(presentation,startInFlight);
  renderTodayIllustration('ready',view);
  state.hidden=true;content.hidden=false;support.hidden=false;
  text('today-title',view.greeting);text('today-context',view.context);
  text('today-recommendation-title',view.recommendation.title);
  text('today-recommendation-reason',view.recommendation.reason);
  text('today-recommendation-outcome',view.recommendation.outcome);
  text('today-estimate',view.recommendation.estimatedMinutes?view.recommendation.estimatedMinutes+' мин':'по плану');
  const estimate=document.getElementById('today-estimate');if(estimate)estimate.hidden=!view.recommendation.estimatedMinutes;
  renderDurations(view);
  renderRoute(view);
  const needsPreview=view.recommendation.action.kind==='adaptive-session'&&!view.recommendation.action.destination;
  if(needsPreview&&todayData.previewError)text('today-recommendation-title','Не удалось подобрать занятие');
  configurePrimary({
    label:needsPreview?(todayData.previewError?'Повторить':'Подбираем занятие'):view.recommendation.ctaLabel,
    kind:needsPreview?'retry-preview':'recommendation',
    disabled:startInFlight||(needsPreview&&!todayData.previewError),
    busy:startInFlight||(needsPreview&&!todayData.previewError),
  });
  const mission=todayData.mission;
  const missionBlock=todayData.session?.blocks?.find(block=>block.id===todayData.execution?.currentBlockId);
  const missionPending=mission?.planSync==='pending'&&mission.planTarget?.sessionId===todayData.session?.id
    &&mission.planTarget?.blockId===missionBlock?.id&&missionBlock?.launch?.kind==='grammar_mission';
  const missionFact=document.getElementById('today-mission-fact')||document.createElement('p');
  if(!missionFact.id){missionFact.id='today-mission-fact';missionFact.className='today-route__guidance';content.append(missionFact)}
  missionFact.hidden=!mission;missionFact.textContent=todayData.missionProjection||'';
  if(missionPending){
    text('today-recommendation-title','Работа сохранена · обновляем план');
    text('today-recommendation-reason','Результат миссии подтверждён сервером. Следующий шаг появится после согласования плана.');
    configurePrimary({label:'Проверить обновление плана',kind:'retry',disabled:startInFlight,busy:false});
  }
  text('today-action-notice',actionNotice||(needsPreview?todayData.previewError:''));
  text('today-rhythm',rhythmLabel(view));text('today-rhythm-detail',rhythmDetail(view));text('today-countdown',view.countdown.label);
  const source=document.getElementById('today-source-note');if(source){source.hidden=view.source!=='offline';source.textContent=view.source==='offline'
    ?view.recommendation.action.kind==='continue-writing-draft'
      ?'Сохранённый текст можно открыть без сети. Проверка с ИИ доступна после подключения.'
      :'Показана сохранённая копия. Новое занятие не запустится без сети; быстрая практика доступна.':''}
  const diagnostic=document.getElementById('today-diagnostic');if(diagnostic){diagnostic.hidden=!view.diagnostic.visible;diagnostic.dataset.state=view.diagnostic.state;
    text('today-diagnostic-title',view.diagnostic.title);text('today-diagnostic-copy',view.diagnostic.copy);
    renderDiagnosticIllustration(diagnostic,view);
  }
  const diagnosticPrimary=view.recommendation.action.kind==='open-diagnostic';
  const defer=document.getElementById('today-diagnostic-defer');if(defer){defer.hidden=!diagnosticPrimary;defer.disabled=startInFlight}
  const returnAction=document.getElementById('today-diagnostic-return');if(returnAction){
    returnAction.hidden=diagnosticPrimary||!view.diagnostic.action;returnAction.disabled=startInFlight;
    returnAction.textContent=view.diagnostic.action?.label||'Вернуться к диагностике';
  }
  if(changed)announce((presentation==='offline'
    ?'Нет сети. Показана сохранённая копия. '
    :presentation==='resume'?'Можно продолжить занятие. ':'Маршрут на сегодня готов. ')+view.recommendation.title)
}

function fallbackOverview(){return{
  goal:null,profile:{needsDiagnostic:false,evidenceCount:0},plan:null,
  retention:{rediagnostic:{due:false}},access:{capabilities:{adaptivePlan:false,shortDiagnostic:false}},
}}
function savedTodayExam(authority){
  return egeMockLocalContinuation(localStorage,{username:authority.owner,generation:authority.ownerGeneration},{
    identity:`${EGE_MOCK_PUBLIC_FORM_ID}@${EGE_MOCK_PUBLIC_FORM_REVISION}`,fingerprint:EGE_MOCK_PUBLIC_FORM_FINGERPRINT,
  });
}
async function loadTodayExam(authority,signal){
  try{
    const payload=await ownedGet('/api/v1/ege-mocks/attempts/current',authority,{optional:true,signal});
    return{source:'online',currentAttempt:payload?.attempt||null,localContinuation:null};
  }catch(error){
    if(apiIsAuthorityFailure(error)){
      if(todayAuthorityCurrent(authority))await invalidateLearningAuthority(authority);
      throw error;
    }
    if(!todayAuthorityCurrent(authority))throw error;
    return apiCanUseOfflineFallback(error)
      ?{source:'offline',currentAttempt:null,localContinuation:savedTodayExam(authority)}
      :null;
  }
}
async function loadTodayMission(authority,signal,session,execution){
  try{
    const block=session?.blocks?.find(item=>item.id===execution?.currentBlockId);
    if(block?.launch?.kind==='grammar_mission'){
      const target=await ownedGet(`/api/v1/grammar/missions/plan-block/${encodeURIComponent(session.id)}/${encodeURIComponent(block.id)}`,authority,{signal});
      if(target?.item)return target.item;
    }
    const page=await ownedGet('/api/v1/grammar/missions/history?limit=1',authority,{signal});
    return Array.isArray(page?.items)?page.items[0]||null:null;
  }catch(error){if(apiIsAuthorityFailure(error))throw error;return null}
}
function previewForStart(data,minutes){
  return data?.preview?.durationMinutes===minutes?data.preview:null;
}
async function loadTodayPreview({initial=false}={}){
  const authority={...todayAuthority,token:todayToken};
  if(!todayData||!todayAuthorityCurrent(authority))return;
  const data=todayData;
  const action=projectToday(currentInput()).recommendation?.action;
  if(action?.kind!=='adaptive-session'){data.previewRequest=null;renderReady();return}
  const minutes=action.adaptiveMinutes;
  if(previewForStart(data,minutes)){renderReady();return}
  if(sameOwner(authority,pendingStart?.authority)&&pendingStart.minutes===minutes){
    data.preview=pendingStart.preview;
    renderReady();
    return;
  }
  const request={};
  data.previewRequest=request;
  data.preview=null;
  data.previewError='';
  const current=()=>todayAuthorityCurrent(authority)&&todayData===data
    &&data.previewRequest===request&&selectedMinutes===minutes;
  if(!initial)renderReady();
  let deadline;
  try{
    const timeout=new Promise(function(_resolve,reject){
      deadline=setTimeout(()=>reject(Object.assign(new Error('Preview timed out'),{code:'REQUEST_TIMEOUT'})),
        TODAY_LOAD_TIMEOUT_MS);
    });
    const result=await Promise.race([
      ownedPost('/api/v1/adaptive-learning/sessions/preview',{durationMinutes:minutes},authority),timeout,
    ]);
    if(!current())return;
    if(result?.preview?.durationMinutes!==minutes
      ||!(/^[0-9a-f]{64}$/u).test(result.preview.previewFingerprint)
      ||!Array.isArray(result.preview.blocks)||!result.preview.blocks.some(block=>block.kind==='learning')){
      data.previewError='Не удалось подобрать учебный блок. Повторите или выберите другое время.';
    }else{
      data.preview=result.preview;
      announce('Первый блок готов. '+projectToday(currentInput()).recommendation.title);
    }
  }catch(error){
    if(!current())return;
    if(apiIsAuthorityFailure(error)){await invalidateLearningAuthority(authority);return}
    data.previewError=apiMessage(error,'request');
    announce(data.previewError);
  }finally{clearTimeout(deadline)}
  if(current())renderReady();
}
async function loadToday(){
  const authority=beginTodayView();startInFlight=false;actionNotice='';todayData=null;
  if(!sameOwner(authority,pendingStart?.authority))pendingStart=null;
  if(!authority){renderState('access');return}
  if(!sameOwner(authority,todayAuthority))return;
  const preferred=profileModule.studyPreferences(S?.learnerPreferences).preferredSessionMinutes;
  selectedMinutes=sameOwner(authority,quickDurationOwner)?10
    :Number.isInteger(preferred)&&preferred>=15&&preferred<=120&&preferred%5===0?preferred:20;
  renderState('loading');
  const adaptiveEnabled=window.__sub?.features?.adaptive_learning===true;
  const controller=new AbortController();todayLoadController=controller;let timedOut=false;let timeout;let examSnapshot=null;
  const deadline=new Promise(function(_resolve,reject){timeout=setTimeout(function(){
    timedOut=true;controller.abort();reject(Object.assign(new Error('Today load timed out'),{code:'REQUEST_TIMEOUT'}));
  },TODAY_LOAD_TIMEOUT_MS)});
  try{
    const results=await Promise.race([Promise.allSettled([
      adaptiveEnabled?ownedGet('/api/v1/adaptive-learning/overview',authority,{signal:controller.signal}):fallbackOverview(),
      adaptiveEnabled?ownedGet('/api/v1/adaptive-learning/sessions/current',authority,{optional:true,signal:controller.signal}):null,
      adaptiveEnabled?ownedGet('/api/v1/adaptive-learning/diagnostics/current',authority,{optional:true,signal:controller.signal}):null,
      loadTodayExam(authority,controller.signal),
    ]),deadline]);
    clearTimeout(timeout);
    if(!todayAuthorityCurrent(authority))return;
    examSnapshot=results[3].status==='fulfilled'?results[3].value:null;
    const failures=results.filter(result=>result.status==='rejected');
    const failure=failures.find(result=>apiIsAuthorityFailure(result.reason))||failures[0];
    if(failure)throw failure.reason;
    const [overview,current,diagnostic,exam]=results.map(result=>result.value);
    if(adaptiveEnabled)await writeAdaptiveOverviewCache(localStorage,authority.owner,overview,Date.now(),authority.ownerGeneration);
    if(!commitToday(authority,function(){todayData={
      overview,session:current?.session||null,execution:current?.execution||null,
      diagnostic,exam,source:navigator.onLine===false?'offline':'online',
    };if(current?.session)pendingStart=null}))return;
    const rendered=todayData;
    await loadTodayPreview({initial:true});
    if(!todayAuthorityCurrent(authority)||todayData!==rendered)return;
    void loadTodayMission(authority,controller.signal,current?.session,current?.execution).then(async function(mission){
      if(!mission||!todayAuthorityCurrent(authority)||todayData!==rendered)return;
      const {grammarMissionProjectionText}=await import('../grammar-mission-history.js');
      if(!todayAuthorityCurrent(authority)||todayData!==rendered)return;
      rendered.mission=mission;rendered.missionProjection=grammarMissionProjectionText(mission);
      renderReady();
    }).catch(function(error){if(todayAuthorityCurrent(authority)&&apiIsAuthorityFailure(error))void invalidateLearningAuthority(authority)});
  }catch(error){
    if(!todayAuthorityCurrent(authority))return;
    if(timedOut){renderState('error','Загрузка заняла слишком много времени. Повторите попытку.');return}
    if(apiIsAuthorityFailure(error)){await invalidateLearningAuthority(authority);return}
    if(apiCanUseOfflineFallback(error)){
      const cached=readAdaptiveOverviewCacheSnapshot(localStorage,authority.owner,Date.now(),authority.ownerGeneration);
      const exam=examSnapshot||{source:'offline',localContinuation:savedTodayExam(authority)};
      if(cached||exam.currentAttempt||exam.localContinuation||currentWritingDraft()){commitToday(authority,function(){todayData={overview:cached?.payload||fallbackOverview(),session:null,execution:null,diagnostic:null,exam,source:'offline'};renderReady()});return}
      renderState('offline');return;
    }
    if([402,403].includes(Number(error?.status))){await recheckLearningAccess();return}
    renderState('error',apiMessage(error,'request'));
  }finally{clearTimeout(timeout);if(todayLoadController===controller)todayLoadController=null}
}

function navigateFromToday(screen,after){
  const authority=ownerAuthority();
  const allowed=()=>sameOwner(authority,ownerAuthority())&&document.body.dataset.learningAccess==='active';
  return nav(screen,after,{beforeCommit:allowed});
}
function openQuickPractice(){navigateFromToday('scr2',function(canCommit){if(canCommit()&&typeof window.wStartPractice==='function')window.wStartPractice()})}
function openPlan(){navigateFromToday('aisy-plan',function(canCommit){if(!canCommit())return;requestAnimationFrame(function(){const target=document.getElementById('adaptive_goal_form');if(!target||target.closest('[hidden]'))return;target.querySelector('input,button')?.focus();target.scrollIntoView({block:'start'})})})}
async function openDiagnostic(){
  if(startInFlight||!todayView?.diagnostic?.action||todayData?.source!=='online')return;
  const authority=Object.freeze({...todayAuthority,token:todayToken});if(!todayAuthorityCurrent(authority))return;
  startInFlight=true;actionNotice='Открываем диагностику…';renderReady();
  try{
    if(!await verifyLearningAccessForLaunch()||!todayAuthorityCurrent(authority))return;
    setDiagnosticDeferred(authority,false);
    const stillOwned=function(){return sameOwner(authority,ownerAuthority())&&window.__sub?.features?.adaptive_learning===true};
    nav('aisy-plan',async function(canCommit){
      if(!canCommit()||!stillOwned())return;
      const progress=await import('./progress.js');
      if(canCommit()&&stillOwned())await progress.openAdaptiveDiagnostic(authority,canCommit);
    },{beforeCommit:stillOwned});
  }catch(error){if(todayAuthorityCurrent(authority)){actionNotice=apiMessage(error,'request');announce(actionNotice)}}
  finally{if(todayAuthorityCurrent(authority)){startInFlight=false;renderReady()}}
}
async function launchCurrentSession(session,execution,authority){
  if(!session||!execution)return nav('aisy-plan');
  const replay=await resumeAdaptiveExecution();
  if(!todayAuthorityCurrent(authority))return false;
  if(replay?.execution){
    const current=await ownedGet('/api/v1/adaptive-learning/sessions/current',authority,{optional:true});
    if(!todayAuthorityCurrent(authority))return false;
    if(!current?.session||!current.execution){await loadTodayRoute();return true}
    session=todayData.session=current.session;
    execution=todayData.execution=current.execution;
  }
  if(execution.readyToFinish){await finishAdaptiveSession(session,execution);await loadToday();return true}
  const block=(session.blocks||[]).find(function(item){return item.id===execution.currentBlockId});
  if(!block)return nav('aisy-plan');
  if(block.kind==='break'){await advanceAdaptiveBreak(session,block,execution);await loadToday();return true}
  return beginAdaptiveBlock(session,block,execution);
}
async function launchAdaptive(minutes,authority){
  if(!await verifyLearningAccessForLaunch()||!todayAuthorityCurrent(authority))return false;
  if(todayData.session)return launchCurrentSession(todayData.session,todayData.execution,authority);
  const preview=previewForStart(todayData,minutes);
  if(!preview)return false;
  if(!sameOwner(authority,pendingStart?.authority)||pendingStart.preview.previewFingerprint!==preview.previewFingerprint){
    pendingStart={authority,minutes,preview,key:idempotencyKey()};
  }
  const created=await ownedPostIdempotent('/api/v1/adaptive-learning/sessions',{
    durationMinutes:pendingStart.minutes,previewFingerprint:pendingStart.preview.previewFingerprint,
  },pendingStart.key,authority);
  const current=await ownedGet('/api/v1/adaptive-learning/sessions/current',authority);
  pendingStart=null;
  todayData.session=current.session||created.session;todayData.execution=current.execution||created.execution;
  return launchCurrentSession(todayData.session,todayData.execution,authority);
}
async function openSavedWriting(action){
  const authority=Object.freeze({...todayAuthority,token:todayToken});
  if(!todayAuthorityCurrent(authority))return;
  startInFlight=true;actionNotice='Открываем сохранённый текст…';renderReady();
  try{
    const opened=await launchTodayWritingDraft(action,{
      isCurrent:()=>todayAuthorityCurrent(authority)&&cur()==='scr1',
      isOwnerCurrent:()=>sameOwner(authority,ownerAuthority())&&document.body.dataset.learningAccess==='active',
      readDrafts:()=>writingDraftRows(S,{37:W37,38:W38}),
      loadTarget:async()=>{
        const [writing,runtime]=await Promise.all([import('./writing.js'),loadAdaptiveSessionRuntime()]);
        return{launchWritingTask:writing.launchWritingTask,active:()=>runtime.adaptiveRuntimeSnapshot().active};
      },
      navigate:nav,
    });
    if(!opened&&todayAuthorityCurrent(authority)){
      actionNotice='Сохранённый текст сейчас недоступен или закреплено другое занятие. Обновите экран.';
      announce(actionNotice);
    }
  }catch(error){if(todayAuthorityCurrent(authority)){actionNotice=apiMessage(error,'request');announce(actionNotice)}}
  finally{if(todayAuthorityCurrent(authority)){startInFlight=false;renderReady()}}
}
async function runPrimary(){
  if(startInFlight)return;
  const primary=document.getElementById('today-primary');const recovery=primary?.dataset.action;
  if(recovery!=='recommendation'){
    if(recovery==='retry')void loadTodayRoute();
    else if(recovery==='retry-preview')void loadTodayPreview();
    else if(recovery==='quick-practice')openQuickPractice();
    else if(recovery==='open-plan')openPlan();
    else if(recovery==='open-profile')navigateTopLevel('scr11');
    return
  }
  const action=todayView?.recommendation?.action;if(!action)return;
  if(action.kind==='open-exam'){
    const authority={...todayAuthority,token:todayToken};
    nav('aisy-ege',null,{beforeCommit:()=>todayAuthorityCurrent(authority)&&document.body.dataset.learningAccess==='active'});return;
  }
  if(action.kind==='quick-practice'){openQuickPractice();return}
  if(action.kind==='open-diagnostic'){await openDiagnostic();return}
  if(action.kind==='continue-writing-draft'){await openSavedWriting(action);return}
  const authority=Object.freeze({...todayAuthority,token:todayToken});if(!todayAuthorityCurrent(authority))return;
  startInFlight=true;actionNotice='Открываем занятие…';renderReady();announce(actionNotice);
  try{
    const opened=await launchAdaptive(action.adaptiveMinutes,authority);
    if(opened===false&&todayAuthorityCurrent(authority)){
      actionNotice='Не удалось открыть занятие. Повторите попытку.';
      announce(actionNotice);
    }
  }catch(error){
    if(!todayAuthorityCurrent(authority))return;
    if(apiIsAuthorityFailure(error)){await invalidateLearningAuthority(authority);return}
    if(['ADAPTIVE_SESSION_PREVIEW_STALE','ADAPTIVE_SESSION_PLAN_STALE','ADAPTIVE_SESSION_ALREADY_CURRENT',
      'ADAPTIVE_INITIAL_DIAGNOSTIC_REQUIRED','ADAPTIVE_GOAL_REQUIRED',
      'ADAPTIVE_SESSION_BLOCK_NOT_CURRENT','ADAPTIVE_SESSION_REVISION_CONFLICT',
      'ADAPTIVE_SESSION_BLOCK_ALREADY_COMPLETED','ADAPTIVE_SESSION_NOT_FOUND'].includes(error?.code)){
      pendingStart=null;
      const refreshed=loadTodayRoute();
      await refreshed;
      if(refreshed===todayRouteLoad&&cur()==='scr1'&&sameOwner(authority,ownerAuthority())){
        actionNotice='Маршрут обновился. Проверьте следующий шаг.';
        renderReady();
        announce(actionNotice);
      }
      return;
    }
    actionNotice=apiMessage(error,'request');announce(actionNotice);
  }finally{if(todayAuthorityCurrent(authority)){startInFlight=false;renderReady()}}
}

function bindToday(){
  mountTodayComposition();
  const primary=document.getElementById('today-primary');if(!primary||primary.dataset.bound)return;primary.dataset.bound='true';
  primary.addEventListener('click',runPrimary);
  document.getElementById('today-choose-practice')?.addEventListener('click',()=>navigateTopLevel('aisy-practice'));
  document.getElementById('today-diagnostic-defer')?.addEventListener('click',function(){
    if(startInFlight||todayView?.recommendation?.action?.kind!=='open-diagnostic')return;
    if(setDiagnosticDeferred({...todayAuthority,token:todayToken},true)){
      const message=todayData.overview?.profile?.needsDiagnostic
        ?'Диагностика отложена. План остаётся предварительным.'
        :'Диагностика отложена. Ваш план доступен.';
      void loadTodayPreview();
      announce(message);
      if(!primary.disabled)primary.focus();
    }
  });
  document.getElementById('today-diagnostic-return')?.addEventListener('click',openDiagnostic);
}

bindToday();
let todayRouteLoad=null;
function loadTodayRoute(){todayRouteLoad=loadToday();return todayRouteLoad}
export async function followTodayContinuation(){
  const loading=todayRouteLoad;
  await loading;
  if(cur()!=='scr1'||todayRouteLoad!==loading||!todayAuthorityCurrent({...todayAuthority,token:todayToken}))return;
  const primary=document.getElementById('today-primary');
  if(!primary||primary.disabled)return;
  if(['recommendation','quick-practice','open-plan'].includes(primary.dataset.action)){
    await runPrimary();
  }else{
    primary.focus({preventScroll:true});
  }
}
function resetToday({preserveDeferral=false}={}){
  if(!preserveDeferral){diagnosticDeferral.reset();quickDurationOwner=null;pendingStart=null}
  todayLoadController?.abort();todayLoadController=null;todayToken+=1;todayAuthority=null;
  todayData=null;todayView=null;startInFlight=false;actionNotice='';selectedMinutes=null;
}
registerAuthorityReset(function(authority){
  diagnosticDeferral.reset(authority);
  if(sameOwner(authority,quickDurationOwner))quickDurationOwner=null;
  if(sameOwner(authority,pendingStart?.authority))pendingStart=null;
  if(!sameOwner(authority,todayAuthority))return;
  resetToday();renderState('access')
});
registerRouteHook(function(id,previous){if(id==='scr1'){loadTodayRoute();return}if(previous==='scr1')resetToday({preserveDeferral:true})});
if(cur()==='scr1')loadTodayRoute();
