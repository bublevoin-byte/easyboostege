/*
 * Экран «Прогресс» (scr10). Раздел 6.1 ТЗ обещает просмотр сохранённого прогресса без сети,
 * поэтому этот экран, в отличие от четырёх ленивых, входит в оболочку и грузится сразу.
 * Локальные streak/word counters остаются частью оболочки, а сводка разделов читает server profile.
 */
import {registerRouteHook} from '../router.js';
import '../modules/progress.js';
import {clearAdaptiveOverviewCache,readAdaptiveOverviewCacheSnapshot,safeEgeMockProjection,writeAdaptiveOverviewCache} from '../adaptive-overview-cache.js';
import {adaptiveRuntimeSnapshot,adaptiveSessionReplacementAvailable,advanceAdaptiveBreak,beginAdaptiveBlock,completeAdaptiveVoiceTutorRepeat,finishAdaptiveSession,resumeAdaptiveExecution} from '../adaptive-session-runtime.js';
import {GRAMMAR_CATALOG} from '../grammar-catalog.js';
import {presentCommercialError,presentPublicBrand,presentPublicPlan} from '../commercial-copy.js';
import {EGE_MOCK_FORECAST_METADATA} from '../../shared/ege-mock-forecast-metadata.js';
import {S,apiCanUseOfflineFallback,apiGet,apiIsAuthorityFailure,apiMessage,apiPost,apiPostIdempotent,apiPut,apiResponseOwner,currentUser,invalidateLearningAuthority,profileModule,progressModule,registerAuthorityReset,registerStartHook,setTxt} from '../app.js';

function syncAdaptivePlanEntries(){
  const enabled=window.__sub?.features?.adaptive_learning===true;
  ['profile_adaptive_plan'].forEach(function(id){
    const entry=document.getElementById(id);if(!entry)return;entry.hidden=!enabled;if(!enabled||entry.dataset.bound)return;entry.dataset.bound='true';
    entry.addEventListener('click',function(){window.tab('scr10');requestAnimationFrame(function(){const destination=document.getElementById('adaptive_plan_title');if(!destination||destination.closest('[hidden]'))return;destination.focus();destination.scrollIntoView({block:'start'})})});
  });
  const upgrade=document.getElementById('adaptive_upgrade');
  if(upgrade&&!upgrade.dataset.bound){upgrade.dataset.bound='true';upgrade.addEventListener('click',function(){window.tab('scr11')})}
}
function markProgressLoading(){
  const root=document.getElementById('progress_guidance');const state=document.getElementById('progress_state_label');const action=document.getElementById('progress_next_action');const evidence=document.getElementById('evidence_progress_summary');const evidenceSource=document.getElementById('evidence_progress_source');
  if(root){root.dataset.state='loading';root.dataset.source='loading';root.setAttribute('aria-busy','true')}
  if(state)state.textContent='Загрузка · сверяем подтверждённые результаты';
  if(action){action.disabled=true;action.textContent='Подождите…';delete action.dataset.kind}
  if(evidence){evidence.dataset.state='loading';evidence.setAttribute('aria-busy','true')}
  if(evidenceSource){evidenceSource.dataset.source='loading';evidenceSource.textContent='Получаем актуальные данные сервера…'}
}
let adaptiveOverviewLoad=Promise.resolve(null);
function renderProgress(){markProgressLoading();const authority=beginAdaptiveView();if(S){const view=progressModule.overview(S,Date.now());
  setTxt('p_streak',String(view.streak));setTxt('p_words',view.learned)}
  adaptiveOverviewLoad=loadAdaptiveOverview(authority);renderRecoveryMap()}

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
  action.onclick=function(){if(action.dataset.kind==='diagnostic'){const target=document.getElementById('adaptive_diagnostic_start');const fallback=document.getElementById('adaptive_plan_title');const destination=target&&!target.hidden?target:fallback;if(destination){destination.focus();destination.scrollIntoView({block:'center'})}return}if(action.dataset.kind==='review'){const destination=document.getElementById('voice_recovery_map');if(destination){destination.tabIndex=-1;destination.focus();destination.scrollIntoView({block:'start'})}return}if(typeof window.navigateTopLevel==='function')window.navigateTopLevel('aisy-practice')};
  evidence.replaceChildren();view.evidence.forEach(function(item){const row=document.createElement('li');row.dataset.evidence=item.id;row.appendChild(classText('strong',item.label+': '+item.count,'progress-evidence__label'));row.appendChild(classText('span',item.detail,'progress-evidence__detail'));evidence.appendChild(row)});
}
function drawEvidenceProgressSummary(profile,{source='online',savedAt=null,unavailable=false}={}){
  const root=document.getElementById('evidence_progress_summary');const sourceNode=document.getElementById('evidence_progress_source');const list=document.getElementById('evidence_progress_modules');if(!root||!sourceNode||!list)return;
  root.dataset.source=source;root.setAttribute('aria-busy','false');sourceNode.dataset.source=source;
  if(source==='offline'){sourceNode.replaceChildren(text('span','Сохранённая копия · данные могут быть не свежими · '),text('time',evidenceCacheTimestamp(savedAt)));sourceNode.querySelector('time').dateTime=new Date(Number(savedAt)).toISOString()}
  else sourceNode.textContent=unavailable?'Актуальные данные сейчас недоступны. Сохранённой копии нет.':'Актуально по данным сервера.';
  root.dataset.state=unavailable?'error':source==='offline'?'offline':'ready';list.replaceChildren();progressModule.evidenceSummary(profile).forEach(function(module){const item=document.createElement('li');const state=unavailable?'unavailable':module.state;const stateLabel=unavailable?'Данные сейчас недоступны':module.stateLabel;item.className='evidence-progress__module';item.dataset.module=module.id;item.dataset.state=state;item.setAttribute('role','listitem');item.setAttribute('aria-label',module.label+': '+stateLabel);item.appendChild(classText('div',module.label,'evidence-progress__module-title'));item.appendChild(classText('div',stateLabel,'evidence-progress__state'));if(!unavailable&&module.state!=='unobserved'){const meter=document.createElement('progress');meter.className='evidence-progress__meter';meter.max=100;meter.value=module.mastery;meter.setAttribute('aria-label',module.label+': освоение '+module.mastery+'%');item.appendChild(meter);item.appendChild(classText('div','Освоение: '+module.mastery+'%','evidence-progress__metric'));item.appendChild(classText('div','Уверенность: '+module.confidence+'% · неопределённость: '+module.uncertainty+'%','evidence-progress__detail'));item.appendChild(classText('div','Свидетельств: '+module.evidenceCount,'evidence-progress__detail'))}else if(!unavailable)item.appendChild(classText('div','Свидетельств пока нет.','evidence-progress__detail'));list.appendChild(item)})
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
function drawAdaptiveAccess(access){if(!access)return;adaptiveAccessState=access;const limited=access.tier==='free';const presentation=presentPublicPlan(access);const panel=document.getElementById('adaptive_access');const title=document.getElementById('adaptive_access_title');const copy=document.getElementById('adaptive_access_copy');const paywall=document.getElementById('adaptive_paywall');const deep=document.getElementById('adaptive_deep_diagnostic_start');const report=document.getElementById('adaptive_detailed_report');const form=document.getElementById('adaptive_goal_form');if(panel){panel.dataset.tier=presentation.id}if(title)title.textContent=presentation.label;if(copy)copy.textContent=presentation.summary;if(deep)deep.hidden=limited||!(access.capabilities&&access.capabilities.deepDiagnostic);if(report){report.dataset.locked=String(limited||!(access.capabilities&&access.capabilities.detailedReports));report.textContent=!limited&&access.capabilities&&access.capabilities.detailedReports?'Открыть подробный отчёт':'Подробный отчёт · недоступен'}if(paywall)paywall.hidden=!limited;if(form)form.querySelectorAll('input,button').forEach(function(control){control.disabled=limited});applyAdaptiveDurationAccess()}
function drawAdaptiveForecast(plan){
  const section=document.getElementById('adaptive_forecast');const range=document.getElementById('adaptive_forecast_range');const confidence=document.getElementById('adaptive_forecast_confidence');const allocation=document.getElementById('adaptive_weekly_allocation');const choices=document.getElementById('adaptive_plan_choices');if(!section||!range||!confidence||!allocation||!choices)return;
  if(!plan||!plan.forecast||!plan.allocation){section.hidden=true;allocation.replaceChildren();choices.replaceChildren();return}
  section.hidden=false;const forecast=plan.forecast;
  if(forecast.status==='exam_date_expired'){range.textContent='Дата экзамена уже наступила. Обновите дату цели, чтобы построить новый прогноз.';confidence.textContent='Прогноз баллов и недельное распределение не рассчитываются для прошедшей даты.';allocation.replaceChildren();choices.replaceChildren();choices.appendChild(text('div','Обновить дату экзамена в цели','adaptive-callout'));return}
  range.textContent='Ориентир: '+plan.forecast.lowScore+'–'+plan.forecast.highScore+' баллов. Для цели нужно около '+forecast.requiredWeeklyMinutes+' минут в неделю.';
  confidence.textContent='Уверенность прогноза '+forecast.confidence+'%. Это диапазон, а не обещание результата; расчёт уточняется по новым самостоятельным ответам.';
  allocation.replaceChildren();(plan.allocation.modules||[]).slice().sort(function(first,second){return second.percentage-first.percentage}).forEach(function(module){const reasons=Array.isArray(module.reasonCodes)?module.reasonCodes.map(function(code){return adaptiveReasonLabels[code]||code}).slice(0,2):[];const row=document.createElement('div');row.className='adaptive-allocation-row';row.appendChild(text('span',adaptiveModuleLabel(module.id)+(reasons.length?' — '+reasons.join(', '):''),'adaptive-allocation-row__copy'));row.appendChild(text('strong',module.percentage+'%','adaptive-allocation-row__value'));allocation.appendChild(row)});
  choices.replaceChildren();(forecast.choices||[]).forEach(function(choice){let label='';if(choice.type==='increase_weekly_time')label=choice.constraintCode==='maximum_supported_weekly_time'?'Поставить '+choice.weeklyMinutes+' минут в неделю и скорректировать цель':'Увеличить время до '+choice.weeklyMinutes+' минут в неделю';else if(choice.type==='adjust_target_score')label='Скорректировать цель до '+choice.targetScore+' баллов';else if(choice.type==='update_exam_date')label='Выбрать новую дату экзамена';if(!label)return;const button=text('button',label);button.type='button';button.className='adaptive-action adaptive-action--quiet';button.addEventListener('click',function(){if(choice.type==='increase_weekly_time'){document.getElementById('adaptive_weekly_minutes').value=choice.weeklyMinutes;document.getElementById('adaptive_weekly_minutes').focus()}else if(choice.type==='adjust_target_score'){document.getElementById('adaptive_target_score').value=choice.targetScore;document.getElementById('adaptive_target_score').focus()}else document.getElementById('adaptive_exam_date').focus()});choices.appendChild(button)});
}

function adaptiveDiagnosticDue(payload){return Boolean(payload&&((payload.profile&&payload.profile.needsDiagnostic)||(payload.retention&&payload.retention.rediagnostic&&payload.retention.rediagnostic.due)))}

function drawAdaptivePlan(payload){
  const root=document.getElementById('adaptive_plan');const summary=document.getElementById('adaptive_plan_summary');if(!root||!summary)return;
  const goal=payload&&payload.goal;const profile=payload&&payload.profile?payload.profile:{};
  drawAdaptiveAccess(payload&&payload.access);
  if(goal){document.getElementById('adaptive_target_score').value=goal.targetScore;document.getElementById('adaptive_exam_date').value=goal.examDate;document.getElementById('adaptive_weekly_minutes').value=goal.weeklyMinutes}
  const observed=Math.max(0,Number(profile.evidenceCount)||0);const confidence=Math.max(0,Number(profile.confidence)||0);
  const skillCount=Array.isArray(profile.skills)&&profile.skills.length?profile.skills.length:21;const establishedSkillCount=Math.max(0,Math.min(skillCount,Number(profile.establishedSkillCount)||0));
  const modules=Array.isArray(profile.modules)?profile.modules.filter(function(module){return module.evidenceCount>0}).sort(function(first,second){return first.mastery-second.mastery}):[];
  const weakest=modules[0];const state=establishedSkillCount===skillCount&&!profile.preliminary?'Профиль подтверждён':'Профиль предварительный';
  const scheduled=Boolean(payload&&payload.retention&&payload.retention.rediagnostic&&payload.retention.rediagnostic.due&&!profile.needsDiagnostic);const diagnostic=profile.needsDiagnostic?' Нужна короткая диагностика для уточнения.':scheduled?' Пора обновить короткую диагностику; занятия остаются доступны.':'';
  const assisted=Number(profile.assistedEvidenceCount)>0&&establishedSkillCount<skillCount?' Результаты с подсказкой не подтверждают владение навыком.':'';
  summary.textContent=state+' · подтверждено навыков: '+establishedSkillCount+' из '+skillCount+' · уверенность '+confidence+'% · данных: '+observed+'.'+(weakest?' Сейчас важнее всего: '+weakest.id+' ('+weakest.mastery+'%).':'')+assisted+diagnostic;
  const focusNode=document.getElementById('adaptive_grammar_focus');const recommendation=payload&&payload.grammarRecommendation;const focus=recommendation&&recommendation.pointer;
  if(focusNode){focusNode.hidden=!focus;if(focus){const topic=GRAMMAR_CATALOG.topics[focus.topicId];const errorLabels={construction_choice:'выбор конструкции',word_or_verb_form:'форма слова или глагола',auxiliary:'вспомогательный глагол',agreement:'согласование',word_order:'порядок слов',negation_or_question:'отрицание или вопрос',confusion_pair:'пара похожих конструкций'};const pair=focus.confusionPair?' · '+focus.confusionPair.replace('__',' ↔ ').replaceAll('_',' '):'';const early=focus.earlyPractice?' · ранняя практика из-за близкого экзамена, без досрочного повышения стадии':'';focusNode.textContent='Точный фокус грамматики: '+(topic&&topic.n||'тема '+focus.topicId)+' · '+(errorLabels[focus.errorCode]||focus.errorCode)+pair+early}}
  drawAdaptiveForecast(payload&&payload.plan);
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

function drawAdaptiveDiagnostic(payload){
  const section=document.getElementById('adaptive_diagnostic');const title=document.getElementById('adaptive_diagnostic_title');const start=document.getElementById('adaptive_diagnostic_start');const form=document.getElementById('adaptive_diagnostic_form');const fieldset=document.getElementById('adaptive_diagnostic_question');const prompt=document.getElementById('adaptive_diagnostic_prompt');const choices=document.getElementById('adaptive_diagnostic_choices');const audio=document.getElementById('adaptive_diagnostic_audio');const complete=document.getElementById('adaptive_diagnostic_complete');const notice=document.getElementById('adaptive_diagnostic_notice');const progress=document.getElementById('adaptive_diagnostic_progress');const label=document.getElementById('adaptive_diagnostic_progress_label');const timing=document.getElementById('adaptive_diagnostic_timing');
  if(!section||!start||!form||!fieldset||!prompt||!choices||!audio||!complete||!notice||!progress||!label||!timing)return;
  const diagnostic=payload&&payload.diagnostic;const item=payload&&payload.item;
  if(!diagnostic){section.hidden=true;return}
  const diagnosticDepth=diagnostic.depth==='deep'?'deep':'short';section.hidden=false;section.dataset.diagnosticId=diagnostic.id;section.dataset.itemId=item&&item.id||'';start.dataset.diagnosticDepth=diagnosticDepth;if(title)title.textContent=diagnosticDepth==='deep'?'Глубокая диагностика':'Короткая диагностика';
  const maxItems=Math.max(1,Number(diagnostic.maxItems)||1);const estimatedMinutes=Math.max(1,Number(diagnostic.estimatedMinutes)||1);const deadlineMinutes=Math.max(1,Number(diagnostic.deadlineMinutes)||1);
  progress.max=maxItems;progress.value=Math.max(0,Math.min(maxItems,Number(diagnostic.answeredItems)||0));label.textContent=progress.value+' из '+maxItems;
  timing.textContent='Около '+estimatedMinutes+' минут · ответы сохраняются. Вернуться нужно в течение '+deadlineMinutes+' минут после старта.';
  const expired=diagnostic.status==='expired';const scheduled=diagnostic.status==='scheduled';start.hidden=!(expired||scheduled);start.textContent=expired?'Начать диагностику заново · около '+estimatedMinutes+' минут':'Начать диагностику · около '+estimatedMinutes+' минут';
  complete.hidden=diagnostic.status==='completed'||!diagnostic.canComplete;form.hidden=!item||diagnostic.status!=='in_progress';fieldset.disabled=form.hidden;
  if(expired){notice.textContent='Время этой попытки истекло. Начните новую — незавершённые ответы не считаются результатом.';choices.replaceChildren();audio.hidden=true;return}
  if(scheduled){notice.textContent='Пора коротко уточнить профиль: результат прошлого этапа устаревает через 4–6 недель.';choices.replaceChildren();audio.hidden=true;return}
  if(diagnostic.status==='completed'){notice.textContent='Диагностика завершена. Профиль пока предварительный и будет уточняться по занятиям.';choices.replaceChildren();audio.hidden=true;return}
  if(diagnostic.canComplete){notice.textContent='Данных достаточно для предварительного результата.';choices.replaceChildren();audio.hidden=true;return}
  if(!item){notice.textContent='Загружаем следующий вопрос…';return}
  prompt.textContent=item.prompt;choices.replaceChildren();
  item.choices.forEach(function(choice,index){const option=document.createElement('label');option.className='aisy-choice adaptive-diagnostic-choice';const input=document.createElement('input');input.type='radio';input.name='adaptive_diagnostic_choice';input.value=choice.id;input.required=true;if(index===0)input.setAttribute('aria-describedby','adaptive_diagnostic_prompt');option.appendChild(input);option.appendChild(document.createTextNode(choice.label));choices.appendChild(option)});
  audio.hidden=item.presentation!=='audio'||!item.speechText;audio.dataset.speechText=item.speechText||'';notice.textContent=(item.measurementNotice?item.measurementNotice+' ':'')+'Выберите один ответ. Подсказок и повторной попытки в диагностике нет.';
}

function focusAdaptiveDiagnosticStep(){requestAnimationFrame(function(){const form=document.getElementById('adaptive_diagnostic_form');const answer=form&&!form.hidden?form.querySelector('input[name="adaptive_diagnostic_choice"]'):null;const complete=document.getElementById('adaptive_diagnostic_complete');const title=document.getElementById('adaptive_diagnostic_title');if(answer)answer.focus();else if(complete&&!complete.hidden)complete.focus();else if(title)title.focus()})}
async function openAdaptiveDiagnostic(expectedOwner,canCommit=()=>true){
  const authority=captureAdaptiveAuthority();if(!authority||!sameAdaptiveOwner(authority,expectedOwner))return;
  const payload=await adaptiveOverviewLoad;
  if(!canCommit()||!adaptiveAuthorityCurrent(authority)||window.__sub?.features?.adaptive_learning!==true||!payload)return;
  const form=document.getElementById('adaptive_diagnostic_form');const complete=document.getElementById('adaptive_diagnostic_complete');
  const section=document.getElementById('adaptive_diagnostic');const start=document.getElementById('adaptive_diagnostic_start');
  if(!section||!start||start.disabled)return;
  if(!section.hidden&&((form&&!form.hidden)||(complete&&!complete.hidden))){focusAdaptiveDiagnosticStep();section.scrollIntoView({block:'start'});return}
  const current=payload.currentDiagnostic?.diagnostic;const restart=current?.status==='expired';
  if(!restart&&!adaptiveDiagnosticDue(payload))return;
  const depth=restart&&current.depth==='deep'?'deep':'short';
  if(!payload.access?.capabilities?.[depth==='deep'?'deepDiagnostic':'shortDiagnostic'])return;
  section.hidden=false;start.hidden=false;start.dataset.diagnosticDepth=depth;
  const title=document.getElementById('adaptive_diagnostic_title');if(title)title.textContent=depth==='deep'?'Глубокая диагностика':'Короткая диагностика';
  section.scrollIntoView({block:'start'});start.click();
}

function bindAdaptiveDiagnostic(){
  const section=document.getElementById('adaptive_diagnostic');const start=document.getElementById('adaptive_diagnostic_start');const deep=document.getElementById('adaptive_deep_diagnostic_start');const form=document.getElementById('adaptive_diagnostic_form');const complete=document.getElementById('adaptive_diagnostic_complete');const audio=document.getElementById('adaptive_diagnostic_audio');const notice=document.getElementById('adaptive_diagnostic_notice');if(!section||!start||!deep||!form||!complete||!audio||!notice||section.dataset.bound)return;
  section.dataset.bound='true';
  async function beginDiagnostic(button,depth){const authority=captureAdaptiveAuthority();if(!authority)return;button.disabled=true;notice.textContent=depth==='deep'?'Начинаем глубокую диагностику…':'Начинаем короткую диагностику…';const key=button.dataset.pendingKey||diagnosticIdempotencyKey(depth);button.dataset.pendingKey=key;try{const result=await adaptivePostIdempotent('/api/v1/adaptive-learning/diagnostics/start',depth==='deep'?{depth:'deep'}:{},key,authority);commitAdaptiveUi(authority,function(){delete button.dataset.pendingKey;drawAdaptiveDiagnostic(result);focusAdaptiveDiagnosticStep()})}catch(error){commitAdaptiveUi(authority,function(){notice.textContent=adaptiveCommercialMessage(error);if(String(error&&error.code)==='ADAPTIVE_PREMIUM_REQUIRED')showAdaptivePaywall(notice.textContent)})}finally{commitAdaptiveUi(authority,function(){button.disabled=false})}}
  start.addEventListener('click',function(){beginDiagnostic(start,start.dataset.diagnosticDepth==='deep'?'deep':'short')});
  deep.addEventListener('click',function(){beginDiagnostic(deep,'deep')});
  form.addEventListener('change',function(){delete form.dataset.pendingKey});
  form.addEventListener('submit',async function(event){event.preventDefault();const selected=form.querySelector('input[name="adaptive_diagnostic_choice"]:checked');if(!selected){notice.textContent='Выберите один ответ.';return}const authority=captureAdaptiveAuthority();if(!authority)return;const button=form.querySelector('button[type="submit"]');button.disabled=true;notice.textContent='Сохраняем ответ…';const key=form.dataset.pendingKey||diagnosticIdempotencyKey('answer');form.dataset.pendingKey=key;try{const result=await adaptivePostIdempotent('/api/v1/adaptive-learning/diagnostics/'+encodeURIComponent(section.dataset.diagnosticId)+'/answers',{itemId:section.dataset.itemId,choiceId:selected.value},key,authority);commitAdaptiveUi(authority,function(){delete form.dataset.pendingKey;drawAdaptiveDiagnostic(result);focusAdaptiveDiagnosticStep()})}catch(error){commitAdaptiveUi(authority,function(){notice.textContent=apiMessage(error,'request')})}finally{commitAdaptiveUi(authority,function(){button.disabled=false})}});
  complete.addEventListener('click',async function(){const authority=captureAdaptiveAuthority();if(!authority)return;complete.disabled=true;notice.textContent='Собираем предварительный профиль…';const key=complete.dataset.pendingKey||diagnosticIdempotencyKey('complete');complete.dataset.pendingKey=key;try{const result=await adaptivePostIdempotent('/api/v1/adaptive-learning/diagnostics/'+encodeURIComponent(section.dataset.diagnosticId)+'/complete',{},key,authority);await loadAdaptiveOverview(authority);commitAdaptiveUi(authority,function(){delete complete.dataset.pendingKey;drawAdaptiveDiagnostic(result);focusAdaptiveDiagnosticStep()})}catch(error){commitAdaptiveUi(authority,function(){notice.textContent=apiMessage(error,'request')})}finally{commitAdaptiveUi(authority,function(){complete.disabled=false})}});
  audio.addEventListener('click',function(){if(!audio.dataset.speechText||!window.speechSynthesis||!window.SpeechSynthesisUtterance){notice.textContent='Озвучка недоступна в этом браузере.';return}window.speechSynthesis.cancel();const utterance=new window.SpeechSynthesisUtterance(audio.dataset.speechText);utterance.lang='en-US';window.speechSynthesis.speak(utterance)});
}

async function resumeAdaptiveDiagnostic(retention,authority){
  if(!adaptiveAuthorityCurrent(authority))return false;
  try{
    const current=await adaptiveGet('/api/v1/adaptive-learning/diagnostics/current',authority);
    if(!current.diagnostic&&retention&&retention.rediagnostic&&retention.rediagnostic.due){const scheduled={diagnostic:{id:'scheduled',status:'scheduled',estimatedMinutes:15,deadlineMinutes:20,answeredItems:0,maxItems:12,canComplete:false},item:null};drawAdaptiveDiagnostic(scheduled);return scheduled}
    drawAdaptiveDiagnostic(current);return current;
  }catch(error){
    if(!adaptiveAuthorityCurrent(authority))return false;
    const message='Не удалось восстановить диагностику. Проверьте сеть и повторите попытку.';
    const notice=document.getElementById('adaptive_diagnostic_notice');if(notice)notice.textContent=message;
    const planNotice=document.getElementById('adaptive_goal_notice');if(planNotice)planNotice.textContent=message;
    return false;
  }
}

function drawAdaptiveDetailedReport(payload){const report=payload&&payload.report;const root=document.getElementById('adaptive_report');const rows=document.getElementById('adaptive_report_rows');const orientation=document.getElementById('adaptive_orientation');const disclaimer=document.getElementById('adaptive_report_disclaimer');if(!report||!root||!rows||!orientation||!disclaimer)return;root.hidden=false;rows.replaceChildren();const guide=report.secondaryOrientation||{};const cefr=guide.cefr&&guide.cefr.range!=='insufficient_evidence'?guide.cefr.range:'пока недостаточно самостоятельных данных';orientation.textContent='Примерный языковой ориентир: CEFR '+cefr+'. Сессий в отчёте: '+report.totals.completedSessions+'.';(report.modules||[]).forEach(function(module){const row=document.createElement('tr');[['th',adaptiveModuleLabel(module.module)],['td',module.completedBlocks],['td',module.plannedMinutes],['td',module.independentEvidence],['td',module.assistedEvidence],['td',module.clientReportedEvidence]].forEach(function(cell,index){const node=text(cell[0],String(cell[1]));if(index===0)node.scope='row';row.appendChild(node)});rows.appendChild(row)});if(!(report.modules||[]).length){const row=document.createElement('tr');const cell=text('td','Завершите первое занятие — данные появятся здесь.');cell.colSpan=6;row.appendChild(cell);rows.appendChild(row)}disclaimer.textContent='Ориентир примерный и неофициальный: это не сертификат и не официальный результат экзамена.'}
function clearAdaptivePrivateUi(authority=adaptiveViewAuthority){
  if(authority&&(!sameAdaptiveOwner(authority,adaptiveViewAuthority)||(Number.isSafeInteger(authority.viewToken)&&authority.viewToken!==adaptiveViewToken)))return false;
  adaptiveAccessState=null;adaptiveSessionPreview=null;adaptiveCurrentSession=null;adaptiveCurrentExecution=null;
  ['adaptive_target_score','adaptive_exam_date','adaptive_weekly_minutes'].forEach(function(id){const input=document.getElementById(id);if(input)input.value=''});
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
  adaptiveViewAuthority=null;adaptiveViewToken+=1;return true;
}
registerAuthorityReset(function(authority){clearAdaptivePrivateUi(authority)});
function bindAdaptiveCommercial(){const button=document.getElementById('adaptive_detailed_report');const notice=document.getElementById('adaptive_report_notice');if(!button||!notice||button.dataset.bound)return;button.dataset.bound='true';button.addEventListener('click',async function(){const authority=captureAdaptiveAuthority();if(!authority)return;button.disabled=true;notice.textContent='Собираем подтверждённые результаты…';try{const payload=await adaptiveGet('/api/v1/adaptive-learning/reports/detailed',authority);commitAdaptiveUi(authority,function(){drawAdaptiveDetailedReport(payload);notice.textContent='Отчёт обновлён по последним завершённым занятиям.'})}catch(error){commitAdaptiveUi(authority,function(){notice.textContent=adaptiveCommercialMessage(error);if(String(error&&error.code)==='ADAPTIVE_PREMIUM_REQUIRED')showAdaptivePaywall(notice.textContent)})}finally{commitAdaptiveUi(authority,function(){button.disabled=false})}})}

async function loadAdaptiveOverview(overviewAuthority=beginAdaptiveView()){
  if(!adaptiveAuthorityCurrent(overviewAuthority))return;
  const root=document.getElementById('adaptive_plan');const form=document.getElementById('adaptive_goal_form');const notice=document.getElementById('adaptive_goal_notice');const errors=document.getElementById('adaptive_goal_errors');if(!root||!form||!notice||!errors)return;
  const planEnabled=window.__sub?.features?.adaptive_learning===true;root.hidden=!planEnabled;
  if(planEnabled){applyPreferredAdaptiveSessionDuration();bindAdaptiveDiagnostic();bindAdaptiveSessionComposer();bindAdaptiveCommercial()}
  if(planEnabled&&!form.dataset.bound){
    form.dataset.bound='true';form.addEventListener('input',function(){delete form.dataset.pendingKey;errors.textContent=''});
    form.addEventListener('submit',async function(event){event.preventDefault();if(!form.reportValidity()){errors.textContent='Проверьте целевой балл, дату экзамена и доступное время в неделю.';return}const button=form.querySelector('button[type="submit"]');button.disabled=true;errors.textContent='';notice.textContent='Сохраняем цель…';
      const payload={targetExam:'ege_english',targetScore:Number(document.getElementById('adaptive_target_score').value),examDate:document.getElementById('adaptive_exam_date').value,weeklyMinutes:Number(document.getElementById('adaptive_weekly_minutes').value)};
      const key=form.dataset.pendingKey||goalIdempotencyKey();form.dataset.pendingKey=key;const goalAuthority=captureAdaptiveAuthority();if(!goalAuthority)return;
      try{const saved=await adaptivePut('/api/v1/adaptive-learning/goal',payload,{'Idempotency-Key':key,'X-EasyBoost-Expected-Owner':goalAuthority.owner},goalAuthority);delete form.dataset.pendingKey;drawAdaptivePlan(saved);try{const previous=readAdaptiveOverviewCacheSnapshot(localStorage,goalAuthority.owner,Date.now(),goalAuthority.ownerGeneration);const refreshed=await adaptiveGet('/api/v1/adaptive-learning/overview',goalAuthority);drawProgressNarrative(refreshed,{previousProfile:cachedComparisonProfile(previous,refreshed.profile)});drawEvidenceProgressSummary(refreshed.profile);drawAdaptivePlan(refreshed);drawEgeMockDashboard(refreshed.egeMock);await writeAdaptiveOverviewCache(localStorage,goalAuthority.owner,refreshed,Date.now(),goalAuthority.ownerGeneration)}catch(_){}if(!adaptiveAuthorityCurrent(goalAuthority))return;notice.textContent='Цель сохранена.'}
      catch(error){if(!adaptiveAuthorityCurrent(goalAuthority))return;errors.textContent=adaptiveCommercialMessage(error);notice.textContent='';if(['ADAPTIVE_FREE_DEMO_USED','ADAPTIVE_BASE_REQUIRED'].includes(String(error&&error.code)))showAdaptivePaywall(errors.textContent)}finally{if(adaptiveAuthorityCurrent(goalAuthority))button.disabled=Boolean(adaptiveAccessState&&adaptiveAccessState.tier==='free')}
    });
  }
  const previousSnapshot=readAdaptiveOverviewCacheSnapshot(localStorage,overviewAuthority.owner,Date.now(),overviewAuthority.ownerGeneration);
  try{const payload=await apiGet('/api/v1/adaptive-learning/overview',adaptiveOwnerHeaders(overviewAuthority));if(!adaptivePayloadOwned(payload,overviewAuthority))throw adaptiveOwnerError();drawProgressNarrative(payload,{previousProfile:cachedComparisonProfile(previousSnapshot,payload.profile)});drawEvidenceProgressSummary(payload.profile);drawEgeMockDashboard(payload.egeMock);await writeAdaptiveOverviewCache(localStorage,overviewAuthority.owner,payload,Date.now(),overviewAuthority.ownerGeneration);if(!adaptiveAuthorityCurrent(overviewAuthority))return;if(!planEnabled)return;setAdaptiveReadOnly(false);drawAdaptivePlan(payload);notice.textContent='';if(payload.goal){await resumeAdaptiveSession(overviewAuthority);if(!adaptiveAuthorityCurrent(overviewAuthority))return}else drawAdaptiveSession(null);const currentDiagnostic=await resumeAdaptiveDiagnostic(payload.retention,overviewAuthority);if(!adaptiveAuthorityCurrent(overviewAuthority)||!currentDiagnostic)return;return {...payload,currentDiagnostic}}catch(error){if(!adaptiveAuthorityCurrent(overviewAuthority))return;if(!apiCanUseOfflineFallback(error)){if(apiIsAuthorityFailure(error)){await invalidateLearningAuthority(overviewAuthority);return}await clearAdaptiveOverviewCache(localStorage,overviewAuthority);if(!adaptiveAuthorityCurrent(overviewAuthority))return;clearAdaptivePrivateUi(overviewAuthority);drawProgressNarrative(null,{source:'unavailable'});drawEvidenceProgressSummary(null,{source:'unavailable',unavailable:true});drawEgeMockDashboard(null);if(planEnabled){setAdaptiveReadOnly(true);notice.textContent='Сессия изменилась. Обновите страницу и войдите снова.'}return}const cached=previousSnapshot;if(cached){drawProgressNarrative(cached.payload,{source:'offline',previousProfile:cached.previousProfile||null});drawEvidenceProgressSummary(cached.payload.profile,{source:'offline',savedAt:cached.savedAt});drawEgeMockDashboard(cached.payload.egeMock);if(!planEnabled)return;drawAdaptivePlan(cached.payload);drawAdaptiveSession(null);drawAdaptiveDiagnostic(null);setAdaptiveReadOnly(true);notice.textContent='Показан последний сохранённый план только для просмотра. Чтобы изменить цель или начать занятие, восстановите сеть.'}else{clearAdaptivePrivateUi(overviewAuthority);drawProgressNarrative(null,{source:'unavailable'});drawEvidenceProgressSummary(null,{source:'unavailable',unavailable:true});drawEgeMockDashboard(null);if(planEnabled)notice.textContent='План сейчас недоступен онлайн. Сохранённого плана для просмотра нет.'}}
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
registerRouteHook(function(id){if(id==='scr10')renderProgress()});
window.addEventListener('adaptive-recovery-launch',function(){renderRecoveryMap()});
window.addEventListener('adaptive-goal-edit',function(){requestAnimationFrame(function(){const input=document.getElementById('adaptive_target_score');if(!input||input.closest('[hidden]'))return;input.focus();input.scrollIntoView({block:'center'})})});

export {applyPreferredAdaptiveSessionDuration,drawAdaptiveDiagnostic,drawAdaptiveForecast,drawAdaptivePlan,drawAdaptiveSession,drawEgeMockDashboard,drawEvidenceProgressSummary,drawProgressNarrative,drawRecoveryMap,loadAdaptiveOverview,openAdaptiveDiagnostic,renderProgress,renderRecoveryMap};
