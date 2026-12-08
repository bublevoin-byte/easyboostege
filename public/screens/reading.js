/* Reading 2.0: lazy canonical catalog, owner-bound rotation and one full-section flow. */
import {back,cur,nav,registerRouteHook} from '../router.js';
import {adaptiveBlockKey,isAdaptiveBlockKey} from '../adaptive-activity-contract.js';
import {illustrationMarkup} from '../aisy-illustrations.js';
import '../modules/reading.js';
import {prepareVoiceTutorContextResult,registerVoiceTutorContextResult} from '../voice-tutor-loader.js';
import {
  EGE_WORDS,S,apiGet,apiIsAuthorityFailure,apiResponseOwner,closeReadingWordPopover,currentOwnerBinding,invalidateLearningAuthority,readingDictionarySelection,readingModule,rEsc,rSync,rWordsHtml,saveDictionaryWordEdit,
  registerAuthorityReset,registerScreenGenerator,save,setTxt,toast,verifyLearningAccessForLaunch,wBase,wSync,
} from '../app.js';
import {
  ackStagedReadingSection,createLearningActivityEvidence,flushStagedReadingSection,prepareLearningActivityRecording,
  recordLearningActivityEvidence,stageReadingSection,
} from '../learning-activity-recorder.js';
import {
  normalizePersonalVocabularyCards,normalizeVocabularyWord,personalVocabularyCardId,upsertReadingVocabularyCard,
} from '../vocabulary-domain.js';
import {registerReadingDictionaryHistory} from '../workshop-entry.js';

const KINDS=['task10','task11','task12_18'];
const DRAFT_KEYS={full:'readingPilotDraft',short:'readingTrainingDraft'};
const SUBMISSION_ID=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/iu;
const SUBMISSION_NAMESPACE=Uint8Array.of(0xb6,0x18,0x65,0xa5,0x98,0xd7,0x4e,0xe3,0x89,0xb7,0x37,0x5d,0x1f,0x6b,0xcd,0x99);
const KIND_META={
  task10:{title:'Task 10',heading:'Задание 10',description:'7 текстов · 8 заголовков',activity:'headings',accent:'coral'},
  task11:{title:'Task 11',heading:'Задание 11',description:'6 пропусков · 7 фрагментов',activity:'gaps',accent:'amber'},
  task12_18:{title:'Task 12–18',heading:'Задания 12–18',description:'длинный текст · 7 вопросов · 4 варианта',activity:'questions',accent:'green'},
};
const AUTO_CHECK_COPY='Формат, ключи, количество элементов и цитаты-доказательства проверены программно. Это оригинальный учебный материал Easy Boost, не официальный вариант ФИПИ и не ручная проверка методистом.';
const TECHNICAL_SET=readingModule.adaptLegacyFallback('task10',{
  hl:['A quieter journey','A useful school habit','Helping close to home'],
  txts:[
    {t:'Students opened a book exchange shelf beside the library. Anyone can leave one book and take another, so useful stories stay in circulation.',a:1,k:'Обмен книгами стал регулярной школьной привычкой.'},
    {t:'A weekend group delivers shopping to neighbours who cannot easily leave home. Each volunteer receives a short list and a nearby address.',a:2,k:'Волонтёры помогают людям в своём районе.'},
  ],
},{title:'Техническая тренировка'});

let catalog=null;
let loadingPromise=null;
let training=null;
let full=null;
let fullTimer=null;
let notice='';
let submissionPending=null;
let closeTrainingReplacement=null;
let reportRequestId=0;
let reportWrite=null;
let launchPending=null;
let readingViewGeneration=0;
let readingContentGeneration=0;
let dialogReturnFocus=null;
let dialogReturnParent=null;
let dictionaryReturn=null;
let RE=null,RQ=null;

function area(){return document.getElementById('r_area')}
function dock(){return document.getElementById('r_action_dock')}
function focusViewHeading(){queueMicrotask(()=>{const container=area(),heading=container?.querySelector('.learning-view-title');if(!heading)return;container.scrollTop=0;heading.tabIndex=-1;heading.focus({preventScroll:true})})}
function setNetworkState(state='',copy=''){
  const status=document.getElementById('r_network_state');if(!status)return;
  status.dataset.networkState=state;status.textContent=copy;status.hidden=!copy;
}
function sameOwner(left,right){return Boolean(left&&right&&left.username===right.username&&left.generation===right.generation)}
function ownerBinding(){return currentOwnerBinding()}
function ownerId(){return ownerBinding()?.username||null}
function readingRouteCurrent(){const screen=document.getElementById('scr7');return Boolean(screen&&(typeof screen.classList?.contains!=='function'||screen.classList.contains('on')))}
function readingRequestCurrent(request,authority){
  return request===readingViewGeneration&&readingRouteCurrent()&&sameOwner(authority,ownerBinding());
}
function setDock(markup=''){
  const host=dock();if(!host)return;
  host.inert=false;host.innerHTML=markup;host.hidden=!markup;
}
function readingPrimary(action,label,attributes=''){
  return '<button class="aisy-button learning-primary" type="button" data-reading-action="'+action+'" '+attributes+'>'+h(label)+'</button>';
}
function readingSecondary(action,label){
  return '<button class="aisy-button aisy-button--secondary" type="button" data-reading-action="'+action+'">'+h(label)+'</button>';
}
function hasActiveReadingPractice(){
  const owner=ownerBinding();
  return Boolean(owner&&((training&&sameOwner(training.authority,owner)&&!training.result)
    ||(full&&sameOwner(full.authority,owner)&&!full.result)));
}
function state(){
  const owner=ownerId();
  if(!owner)return null;
  S.readingPilot=readingModule.migrateLegacyState(owner,S.readingPilot||S.read);
  return S.readingPilot;
}
function learningProgress(owner,writable){
  return readingModule.projectReadingProgress(owner,writable,S.readingFullProgress);
}
function h(value){return rEsc(value)}
function formatTime(milliseconds){
  const seconds=Math.max(0,Math.floor(Number(milliseconds||0)/1000));
  return String(Math.floor(seconds/60)).padStart(2,'0')+':'+String(seconds%60).padStart(2,'0');
}
function setHeader(summary,text,completed=0,total=1,progressLabel='Прогресс чтения'){
  setTxt('r_sumline',summary);setTxt('r_today',text);
  const value=Math.max(0,Math.min(100,Math.round(Number(completed||0)/Math.max(1,Number(total)||1)*100)));
  const progress=document.querySelector('#scr7 .learning-route__progress');
  if(progress){progress.setAttribute('aria-label',progressLabel);progress.setAttribute('aria-valuenow',String(value))}
  const bar=document.getElementById('r_bar');if(bar)bar.style.width=Math.max(2,value)+'%';
}
function statusMarkup(kind,title,copy,actions=''){
  return '<section class="reading-status reading-status--'+kind+'" role="'+(kind==='error'?'alert':'status')+'" aria-live="polite">'
    +rIllustration('recovery','small','aisy-learning-state-art')
    +'<span class="reading-status__mark" aria-hidden="true">'+(kind==='loading'?'<span class="reading-spinner"></span>':(kind==='error'?'!':'·'))+'</span>'
    +'<h2>'+h(title)+'</h2><p>'+h(copy)+'</p>'+actions+'</section>';
}
function rIllustration(scene,size='small',className='aisy-learning-feedback-art'){return typeof illustrationMarkup==='function'?illustrationMarkup(scene,{size,className}):''}
function renderLoading(){
  readingContentGeneration++;
  setDock();
  const offline=navigator.onLine===false;
  setNetworkState(offline?'offline':'loading',offline?'Нет сети. Ищем ранее сохранённый каталог Reading в кэше устройства.':'Проверяем свежую версию каталога Reading.');
  setHeader('Загружаем 60 комплектов','Три формата чтения',0,1,'Загрузка каталога Reading');
  area().innerHTML='<section class="reading2"><div class="reading-skeleton" aria-hidden="true"><i></i><i></i><i></i></div>'
    +statusMarkup('loading','Каталог загружается','Подключаем три формата и проверяем версию.')+'</section>';
}
function renderOwnerError(){
  readingContentGeneration++;
  setDock();
  setNetworkState('error','Активный владелец сессии не подтверждён.');
  setHeader('Доступ не подтверждён','Reading 2.0',0,1,'Доступ к Reading');
  area().innerHTML='<section class="reading2">'+statusMarkup('error','Нужна подтверждённая сессия','Мы не начинаем Reading без owner ID из активной серверной сессии.')+'</section>';
}
function renderCatalogError(){
  readingContentGeneration++;
  const offline=navigator.onLine===false;
  setNetworkState(offline?'cache-required':'error',offline?'Каталог ещё не сохранён на этом устройстве: для первого открытия подключитесь к сети.':'Каталог не загрузился. Повторите запрос.');
  setHeader('Каталог недоступен',offline?'Нет сети':'Ошибка загрузки',0,1,'Доступность каталога Reading');
  const actions='<div class="reading-actions"><button class="reading-action reading-action--secondary" type="button" data-reading-action="technical">Техническая тренировка</button></div>';
  area().innerHTML='<section class="reading2">'+statusMarkup('error','Каталог не загрузился',offline?'Нет доступа к кэшу каталога. Подключитесь к сети и повторите.':'Не удалось проверить все 60 комплектов. Прогресс не изменён.',actions)+'</section>';
  setDock(readingPrimary('retry','Повторить загрузку'));
  bindActions();
}
function validationDetails(){
  return '<details class="reading-validation"><summary>Автоматически проверено</summary><p>'+h(AUTO_CHECK_COPY)+'</p><p>Официальная рамка: задание 10 — 7 из 8 соответствий, максимум 3 балла; задание 11 — 6 из 7, максимум 2; задания 12–18 — 7 вопросов по 4 варианта, максимум 7. Весь раздел: 12 первичных баллов и 20 полей ответа. Рекомендация ФИПИ — 30 минут внутри письменной части, без отдельного принудительного cutoff. Формат 2026 года не изменён относительно 2025 года по сохранённой сверке первичных источников.</p></details>';
}
function kindStats(kind,summary){
  const item=summary.perKind[kind];
  return '<dl class="reading-kind-stats"><div><dt>Новые</dt><dd>'+item.newSets+'</dd></div><div><dt>Пройдены</dt><dd>'+item.completedSets+'</dd></div>'
    +'<div><dt>Слабые</dt><dd>'+item.weakSets+'</dd></div><div><dt>К повтору</dt><dd>'+item.dueSets+'</dd></div></dl>';
}
function reportConfidence(value){return {insufficient:'данных недостаточно',low:'низкая',medium:'средняя',high:'высокая'}[value]||'данных недостаточно'}
function reportTrend(value){return {up:'растёт',down:'снизилась',steady:'стабильна',insufficient_evidence:'пока недостаточно данных'}[value]||'пока недостаточно данных'}
function reportLoadingMarkup(){
  return '<section class="reading-report reading-report--loading" role="status" aria-live="polite">'+rIllustration('thinking')+'<h2>Обновляем отчёт</h2><p>Собираем только сохранённые завершённые попытки Reading.</p></section>';
}
function baseReportMarkup(report){
  const base=report.base,accuracy=base.accuracy;
  const weakest=base.weakestSkill?base.weakestSkill.label:'определим после тренировок обоих навыков';
  const recent=base.recentAttempts.length?'<div class="reading-report-table-wrap"><table class="reading-report-table"><caption>Последние сохранённые попытки</caption><thead><tr><th scope="col">Тренировка</th><th scope="col">Результат</th><th scope="col">Время</th><th scope="col">Условия</th></tr></thead><tbody>'+base.recentAttempts.map((attempt,index)=>'<tr data-reading-history-kind="'+h(attempt.kind)+'"><th scope="row">'+h(attempt.label)
    +(attempt.work?'<button class="reading-report-action reading-report-action--work" type="button" data-reading-action="open-history" data-history-index="'+index+'" aria-label="'+h('Открыть работу: '+attempt.label)+'">Открыть работу</button>':'')
    +'</th><td>'+attempt.score+' / '+attempt.maxScore+' · '+attempt.accuracyPercent+'%</td><td>'+attempt.durationMinutes+' мин</td><td>'+(attempt.incomplete?'С пропусками':attempt.independent?'самостоятельно':'с поддержкой')+'</td></tr>').join('')+'</tbody></table></div>':'<p class="reading-report-empty">Пока недостаточно данных: завершите первую тренировку, и здесь появится сохранённый результат.</p>';
  const participation=report.evidence.participationAttempts||0;
  return '<section class="reading-report" aria-labelledby="reading-report-title"><div class="reading-report-head"><div><h2 id="reading-report-title">Краткий отчёт</h2><p>Базовая сводка по '+report.evidence.includedAttempts+' завершённым попыткам: '+report.evidence.independentAttempts+' самостоятельных, '+report.evidence.assistedAttempts+' с поддержкой.'+(participation?' Работ с пропусками в истории: '+participation+'.':'')+'</p></div></div><div class="reading-report__grid">'
    +'<p><strong>'+(accuracy?accuracy.percent+'%':'—')+'</strong><span>точность · '+(accuracy?accuracy.correct+' / '+accuracy.total:'пока недостаточно данных')+'</span></p>'
    +'<p><strong>'+h(reportTrend(base.recentTrend.state))+'</strong><span>недавняя динамика · '+base.recentTrend.recentSampleSize+' + '+base.recentTrend.previousSampleSize+' попытки</span></p>'
    +'<p><strong>'+h(weakest)+'</strong><span>слабейший навык · уверенность '+h(reportConfidence(base.weakestSkill?.confidence))+'</span></p></div>'+recent
    +'<div class="aisy-learning-feedback-head">'+rIllustration(base.recentAttempts.length?'progress-folder':'empty')+'<p class="reading-report-recommendation"><strong>Что дальше.</strong> '+h(base.recommendation.text)+'</p></div></section>';
}
function performanceRows(rows,key,label){
  if(!rows.length)return '<p class="reading-report-empty">Недостаточно данных для этой разбивки.</p>';
  return '<div class="reading-report-table-wrap"><table class="reading-report-table"><thead><tr><th scope="col">'+h(label)+'</th><th scope="col">Точность</th><th scope="col">Выборка</th><th scope="col">Уверенность</th></tr></thead><tbody>'+rows.map((row)=>'<tr><th scope="row">'+h(String(row[key]).replaceAll('-',' '))+'</th><td>'+row.correct+' / '+row.total+' · '+row.percent+'%</td><td>'+row.sampleSize+'</td><td>'+h(reportConfidence(row.confidence))+'</td></tr>').join('')+'</tbody></table></div>';
}
function expandedReportMarkup(report){
  const expanded=report.expanded;
  const skills=expanded.skills.map((skill)=>'<article><h3>'+h(skill.label)+'</h3><p><strong>'+(skill.percent==null?'—':skill.percent+'%')+'</strong> · '+skill.correct+' / '+skill.total+' · '+skill.sampleSize+' наблюдений</p><progress max="100" value="'+(skill.percent||0)+'" aria-label="'+h(skill.label)+': '+(skill.percent==null?'нет данных':skill.percent+' процентов')+'"></progress><small>Уверенность: '+h(reportConfidence(skill.confidence))+'</small></article>').join('');
  const pace=expanded.pace.state==='available'?'<p><strong>'+expanded.pace.averageSecondsPerField+' сек.</strong> в среднем на поле · выборка '+expanded.pace.sampleSize+'. Полных разделов: '+expanded.pace.fullSectionSampleSize+(expanded.pace.fullSectionAverageMinutes==null?'':', среднее '+expanded.pace.fullSectionAverageMinutes+' мин')+'.</p>':'<p>Недостаточно данных о темпе: нужны как минимум две попытки с фактическим временем.</p>';
  const repeats=expanded.repeatErrors.state==='available'?'<ul class="reading-report-list">'+expanded.repeatErrors.sets.map((set)=>'<li><strong>'+h(set.title)+'</strong><span>'+set.errorAttempts+' попытки с ошибками из '+set.sampleSize+' · '+set.accuracyPercent+'%</span></li>').join('')+'</ul>':'<p>Недостаточно данных о повторных ошибках: вывод появляется только после двух ошибок в одном каноническом комплекте.</p>';
  const comparison=expanded.comparison.state==='available'?'<p>Последние '+expanded.comparison.recentSampleSize+': '+expanded.comparison.recentAccuracyPercent+'%; предыдущие '+expanded.comparison.previousSampleSize+': '+expanded.comparison.previousAccuracyPercent+'%. Изменение '+(expanded.comparison.deltaPercentagePoints>0?'+':'')+expanded.comparison.deltaPercentagePoints+' п. п.; уверенность '+h(reportConfidence(expanded.comparison.confidence))+'.</p>':'<p>Недостаточно данных для сравнения: нужны минимум четыре завершённые попытки.</p>';
  const allocation=expanded.recommendation.timeAllocation.length?'<ul class="reading-report-list">'+expanded.recommendation.timeAllocation.map((item)=>'<li><strong>'+h(item.label)+'</strong><span>'+item.minutesPer30+' из 30 минут следующего занятия</span></li>').join('')+'</ul>':'';
  return '<section class="reading-report reading-expanded-report" aria-labelledby="reading-expanded-report-title"><div class="reading-report-head"><div><p class="reading-kicker">PREMIUM · ТОЛЬКО ДОПОЛНЕНИЕ</p><h2 id="reading-expanded-report-title">Расширенный персональный отчёт</h2><p>Детерминированная сводка без runtime-ИИ.</p></div><button class="reading-report-action" type="button" data-reading-action="retry-report">Обновить расширенный отчёт</button></div>'
    +'<div class="reading-skill-report">'+skills+'</div><section><h3>Темы</h3>'+performanceRows(expanded.topics,'topic','Тема')+'</section><section><h3>Уровни CEFR банка</h3>'+performanceRows(expanded.cefr,'cefr','Маркировка банка')+'</section>'
    +'<section><h3>Темп</h3>'+pace+'<small>30 минут — рекомендация ФИПИ внутри письменной части, не принудительный cutoff.</small></section><section><h3>Повторные ошибки</h3>'+repeats+'</section><section><h3>Сравнение недавних попыток</h3>'+comparison+'</section><section><h3>Рекомендация по времени</h3><p>'+h(expanded.recommendation.text)+'</p>'+allocation+'</section><p class="reading-report-disclosure">'+h(expanded.disclosure)+'</p></section>';
}
function premiumExplanation(){
  return '<aside class="reading-premium-note"><strong>Premium добавляет только</strong> голосовой разбор ошибок и расширенный персональный отчёт. Все 60 комплектов, три тренировки, полный раздел, текстовый доказательный разбор, слова и личный план уже доступны с обычной активной подпиской.</aside>';
}
function reportErrorMarkup({premium=false,changed=false}={}){
  const title=changed?'Доступ к расширенному отчёту изменился':'Не удалось обновить отчёт';
  const copy=changed?'Сервер больше не подтверждает Premium. Базовый Reading и полный текстовый разбор остаются доступны.':'Повторите загрузку. '+(premium?'Статус Premium не изменён: ошибка сети не считается отсутствием подписки.':'Базовый Reading остаётся доступен.');
  return '<section class="reading-report reading-report--error" role="status" aria-live="polite">'+rIllustration('recovery')+'<h2>'+h(title)+'</h2><p>'+h(copy)+'</p><button class="reading-report-action" type="button" data-reading-action="retry-report">Повторить загрузку отчёта</button></section>';
}
function setReportMarkup(markup,attempts=[],authority=null){
  const shell=area()?.querySelector('.reading-report-shell');
  if(!shell)return;
  shell.innerHTML=markup;
  shell.querySelectorAll('[data-reading-action="retry-report"]').forEach((button)=>button.addEventListener('click',()=>loadReadingReport()));
  shell.querySelectorAll('[data-reading-action="open-history"]').forEach((button)=>button.addEventListener('click',()=>{
    if(shell.isConnected&&readingRouteCurrent()&&sameOwner(authority,ownerBinding()))openSavedWork(attempts[Number(button.dataset.historyIndex)]?.work,authority);
  }));
}
function clearPremiumProjection(){
  if(window.__sub?.entitlements)window.__sub={...window.__sub,entitlements:{...window.__sub.entitlements,voice_tutor:false}};
}
function clearSubscriptionProjection(){
  if(window.__sub)window.__sub={...window.__sub,active:false,entitlements:{...window.__sub.entitlements,voice_tutor:false}};
}
async function loadReadingReport(){
  const requestId=++reportRequestId,request=readingViewGeneration,authority=ownerBinding();
  const premium=window.__sub?.entitlements?.voice_tutor===true;
  if(!authority||!readingRequestCurrent(request,authority))return;
  const options={headers:{'X-EasyBoost-Expected-Owner':authority.username}};
  setReportMarkup(reportLoadingMarkup());
  try{
    if(sameOwner(reportWrite?.authority,authority))await reportWrite.promise;
    if(requestId!==reportRequestId||!readingRequestCurrent(request,authority))return;
    const report=await apiGet('/api/v1/reading/report?scope='+(premium?'expanded':'base'),options);
    if(apiResponseOwner(report)!==authority.username){
      await invalidateLearningAuthority({owner:authority.username,ownerGeneration:authority.generation});return;
    }
    if(requestId!==reportRequestId||!readingRequestCurrent(request,authority)||!area()?.querySelector('.reading-report-shell'))return;
    setReportMarkup(baseReportMarkup(report)+(report.expanded?expandedReportMarkup(report):premiumExplanation()),report.base.recentAttempts,authority);
  }catch(error){
    if(requestId!==reportRequestId||!readingRequestCurrent(request,authority)||!area()?.querySelector('.reading-report-shell'))return;
    if(apiIsAuthorityFailure(error)){await invalidateLearningAuthority({owner:authority.username,ownerGeneration:authority.generation});return}
    if(error?.code==='READING_PREMIUM_REQUIRED'){
      clearPremiumProjection();
      try{
        const base=await apiGet('/api/v1/reading/report?scope=base',options);
        if(apiResponseOwner(base)!==authority.username){await invalidateLearningAuthority({owner:authority.username,ownerGeneration:authority.generation});return}
        if(requestId===reportRequestId&&readingRequestCurrent(request,authority))setReportMarkup(baseReportMarkup(base)+reportErrorMarkup({changed:true}),base.base.recentAttempts,authority);
      }catch(fallbackError){
        if(apiIsAuthorityFailure(fallbackError))await invalidateLearningAuthority({owner:authority.username,ownerGeneration:authority.generation});
        else if(requestId===reportRequestId&&readingRequestCurrent(request,authority))setReportMarkup(reportErrorMarkup({changed:true}));
      }
      return;
    }
    if(error?.code==='SUBSCRIPTION_REQUIRED'){
      clearSubscriptionProjection();
      setReportMarkup('<section class="reading-report reading-report--error" role="alert" aria-live="polite"><h2>Доступ к отчёту изменился</h2><p>Сервер больше не подтверждает активную подписку. Ранее показанные данные отчёта удалены; проверьте статус доступа в профиле.</p></section>');
      return;
    }
    setReportMarkup(reportErrorMarkup({premium}));
  }
}
function renderHub(){
  readingContentGeneration++;
  pauseFull();
  full=null;training=null;RE=null;RQ=null;
  const owner=ownerId(),current=state();if(!catalog||!owner||!current)return;
  readDraft('short');readDraft('full');
  const summary=readingModule.catalogSummary(catalog,owner,learningProgress(owner,current).history,Date.now());
  if(navigator.onLine===false)setNetworkState('cache-ready','Офлайн: сохранённый каталог Reading доступен на этом устройстве; новые результаты останутся в очереди владельца до подключения.');
  else setNetworkState();
  setHeader(summary.completedSets?('Пройдено '+summary.completedSets+' из 60 комплектов'):'60 комплектов для ротации','Три формата чтения',summary.completedSets,60,'Пройденные комплекты Reading');
  const cards=KINDS.map((kind)=>'<article class="reading-launch-card reading-launch-card--'+KIND_META[kind].accent+'"><div class="reading-launch-card__head"><span aria-hidden="true">'+(kind==='task10'?'10':kind==='task11'?'11':'12–18')+'</span><div><h2>'+KIND_META[kind].title+'</h2><p>'+KIND_META[kind].description+'</p></div></div>'+kindStats(kind,summary)
    +'<button class="reading-action reading-action--secondary" type="button" data-reading-action="training" data-kind="'+kind+'">Начать '+KIND_META[kind].title+'</button></article>').join('');
  const noticeMarkup=notice?'<p class="reading-notice" role="status" aria-live="polite">'+h(notice)+'</p>':'';notice='';
  area().innerHTML='<section class="reading2 reading-hub learning-view-enter"><header class="reading-title aisy-learning-intro"><div class="aisy-learning-intro__copy"><h2 class="learning-view-title">Каталог чтения</h2><p>60 комплектов для трёх форматов ЕГЭ. Выбери отдельную тренировку или выполни раздел целиком.</p></div>'+rIllustration('reading','section','aisy-learning-intro__art')+'</header>'+noticeMarkup
    +'<section class="reading-full-card"><div><h2>Полный раздел 10–18</h2><p>9 заданий · 20 полей ответа · единый таймер</p></div></section>'
    +'<section class="reading-card-grid">'+cards+'</section><section class="reading-report-shell" aria-live="polite">'+reportLoadingMarkup()+'</section>'+validationDetails()+'</section>';
  const savedTraining=S.readingTrainingDraft;
  const savedFull=S.readingPilotDraft&&readingModule.restoreFullAttempt(S.readingPilotDraft,catalog,owner).ok;
  const fullAction=savedFull?'resume-full':'full-intro';
  const fullLabel=savedFull?'Продолжить полный раздел':'Полный раздел 10–18';
  setDock(savedTraining&&savedTraining.phase!=='result'
    ?readingPrimary('resume-training','Продолжить тренировку')+readingSecondary(fullAction,fullLabel)
    :readingPrimary(fullAction,fullLabel)+(savedTraining?readingSecondary('resume-training','Открыть последний разбор'):''));
  bindActions();focusViewHeading();void loadReadingReport();
}

function emptyAnswers(kind,set){
  const length=kind==='task10'?set.task.texts.length:kind==='task11'?set.task.answers.length:set.task.questions.length;
  return Array.from({length},()=>null);
}
function readDraft(kind,authority=ownerBinding()){
  if(!S||!sameOwner(authority,ownerBinding()))return {revision:0,draft:null};
  const key=DRAFT_KEYS[kind];
  const current=window.EasyBoostStore.readReadingDraft(authority,kind,S[key]);
  if(current.draft!==undefined)S[key]=current.draft;
  return current;
}
function writeDraft(authority,kind,revision,snapshot,options){
  const outcome=window.EasyBoostStore.writeReadingDraft(authority,kind,revision,snapshot,options);
  const remember=(result)=>{
    if(result.ok&&sameOwner(authority,ownerBinding()))S[DRAFT_KEYS[kind]]=result.draft;
    return result;
  };
  return outcome?.then?outcome.then(remember):remember(outcome);
}
function draftConflict(kind){
  if(!readingRouteCurrent())return;
  if(kind==='full'){
    stopFullTimer();full=null;RE=null;
    if(!restoreDraft())renderHub();
  }else{
    training=null;RQ=null;
    if(!restoreTrainingDraft())renderHub();
  }
  setNetworkState('draft-conflict','В другой вкладке сохранена более свежая версия. Показаны актуальные данные.');
}
function draftProblem(kind,result){
  if(result.reason==='stale')draftConflict(kind);
  else if(result.reason!=='owner_changed')setNetworkState('draft-error','Не удалось записать изменение. Попробуйте ещё раз.');
}
function afterDraftWrite(item,operation){
  // Keep the installed client's synchronous route for same-turn Android writes.
  const outcome=item.draftWrite?item.draftWrite.then(operation):operation();
  if(!outcome?.then)return outcome;
  const finished=Promise.resolve(outcome).finally(()=>{if(item.draftWrite===finished)item.draftWrite=null});
  item.draftWrite=finished;
  return finished;
}
function trainingSnapshot(item){
  return {schema:'reading-training-v1',owner:{...item.authority},catalogRevision:catalog?.revision??0,
    set:{id:item.set.id,revision:item.set.revision},kind:item.kind,answers:item.answers.slice(),
    startedAt:item.startedAt,finishedAt:item.finishedAt||null,position:item.position||0,phase:item.result?'result':'question',
    evidence:JSON.parse(JSON.stringify(item.evidence)),...(item.planBlockKey?{planBlockKey:item.planBlockKey}:{})};
}
function restoreTrainingDraft({activeOnly=false,current=readDraft('short')}={}){
  const snapshot=current.draft;if(!snapshot||!catalog)return false;
  if(activeOnly&&snapshot.phase==='result')return false;
  const authority=ownerBinding(),set=catalog.sets.find((item)=>item.id===snapshot.set?.id&&item.revision===snapshot.set?.revision&&item.kind===snapshot.kind);
  const count=set?emptyAnswers(set.kind,set).length:0;
  const max=set?(set.kind==='task10'?set.task.headings.length:set.kind==='task11'?set.task.fragments.length:4):0;
  const answers=snapshot.answers,evidence=snapshot.evidence;
  if(snapshot.schema!=='reading-training-v1'||!sameOwner(snapshot.owner,authority)||snapshot.catalogRevision!==catalog.revision||!set
    ||!Array.isArray(answers)||answers.length!==count||answers.some((answer)=>answer!==null&&(!Number.isInteger(answer)||answer<0||answer>=max))
    ||(set.kind!=='task12_18'&&new Set(answers.filter((answer)=>answer!==null)).size!==answers.filter((answer)=>answer!==null).length)
    ||!Number.isFinite(snapshot.startedAt)||snapshot.startedAt<=0||!evidence||typeof evidence.id!=='string'||evidence.startedAt!==snapshot.startedAt
    ||!['question','result'].includes(snapshot.phase)||(snapshot.phase==='result'&&(answers.includes(null)||!Number.isFinite(snapshot.finishedAt)||snapshot.finishedAt<snapshot.startedAt))){
    void writeDraft(authority,'short',current.revision,null);
    notice='Черновик тренировки устарел или относится к другому аккаунту. Начните новый комплект.';return false;
  }
  pauseFull();full=null;RE=null;
  training={owner:authority.username,authority,kind:set.kind,set,answers:answers.slice(),startedAt:snapshot.startedAt,draftRevision:current.revision,
    evidence:JSON.parse(JSON.stringify(evidence)),position:Number.isInteger(snapshot.position)?snapshot.position:0,
    planBlockKey:snapshot.planBlockKey&&isAdaptiveBlockKey(snapshot.planBlockKey)?snapshot.planBlockKey:null,
    finishedAt:Number.isFinite(snapshot.finishedAt)?snapshot.finishedAt:null,result:snapshot.phase==='result'?readingModule.scoreSet(set,answers):null};
  RQ=set.kind==='task12_18'?training:null;
  if(training.result){
    renderTrainingResult();
    if(training.planBlockKey)reportTrainingResult(training);
  }else{renderTraining(training.position,true);setNetworkState('restored','Тренировка восстановлена на этом устройстве: ответы и время сохранены.')}
  return true;
}
function selectedOptions(count,selected,alphabet=false){
  let options='<option value="">Не выбрано</option>';
  for(let index=0;index<count;index++)options+='<option value="'+index+'"'+(selected===index?' selected':'')+'>'+(alphabet?String.fromCharCode(65+index):String(index+1))+'</option>';
  return options;
}
function taskMarkup(set,answers,fullMode=false){
  const readingText=fullMode?h:rWordsHtml;
  const kind=set.kind,disabled=(fullMode?full?.submission:training?.result)?' disabled':'';
  if(kind==='task10'){
    const headings=set.task.headings.map((heading,index)=>'<li data-reading-heading><b>'+String.fromCharCode(65+index)+'.</b> '+h(heading)+'</li>').join('');
    const rows=set.task.texts.map((text,index)=>'<article class="reading-field-card"><div class="reading-text"><strong>Текст '+h(text.id)+'</strong><p>'+readingText(text.text)+'</p></div><label>Заголовок для текста '+h(text.id)+'<select class="'+(answers[index]===null?'':'is-selected')+'" data-reading-answer data-kind="task10" data-position="'+index+'" aria-label="Ответ для текста '+h(text.id)+'"'+disabled+'>'+selectedOptions(set.task.headings.length,answers[index],true)+'</select></label></article>').join('');
    return '<section data-reading-kind="task10"><div class="reading-options"><h2>'+set.task.headings.length+' заголовков, один лишний</h2><ol>'+headings+'</ol></div>'+rows+'</section>';
  }
  if(kind==='task11'){
    const fragments=set.task.fragments.map((fragment,index)=>'<li data-reading-fragment><b>'+String.fromCharCode(65+index)+'.</b> '+h(fragment)+'</li>').join('');
    const passage=set.task.segments.map((segment,index)=>readingText(segment)+(index<answers.length?'<span class="reading-gap">['+(answers[index]===null?String(index+1):String.fromCharCode(65+answers[index]))+']</span>':'' )).join('');
    const rows=answers.map((answer,index)=>'<label class="reading-field-card">Пропуск '+String.fromCharCode(65+index)+'<select class="'+(answer===null?'':'is-selected')+'" data-reading-answer data-kind="task11" data-position="'+index+'" aria-label="Ответ для пропуска '+String.fromCharCode(65+index)+'"'+disabled+'>'+selectedOptions(set.task.fragments.length,answer,true)+'</select></label>').join('');
    return '<section data-reading-kind="task11"><div class="reading-reference-row"><article class="reading-passage reading-text"><h2>Текст с '+answers.length+' пропусками</h2><p>'+passage+'</p></article><div class="reading-options"><h2>'+set.task.fragments.length+' фрагментов, один лишний</h2><ol>'+fragments+'</ol></div></div><div class="reading-field-grid">'+rows+'</div></section>';
  }
  const questions=set.task.questions.map((question,index)=>'<fieldset class="reading-question" data-reading-question><legend><span>'+(index+12)+'</span>'+h(question.prompt)+'</legend><div class="reading-radio-list" role="radiogroup" aria-label="Ответ на задание '+(index+12)+'">'+question.options.map((option,optionIndex)=>{const selected=answers[index]===optionIndex;return '<label class="aisy-choice '+(selected?'is-selected':'')+'"><input type="radio" name="reading-'+(fullMode?'full':'training')+'-'+index+'" value="'+optionIndex+'" data-reading-answer data-kind="task12_18" data-position="'+index+'" aria-label="Задание '+(index+12)+', вариант '+(optionIndex+1)+'" aria-checked="'+selected+'"'+(selected?' checked':'')+disabled+'><span><b>'+(optionIndex+1)+'.</b> '+h(option)+(selected?'<small>Выбрано</small>':'')+'</span></label>'}).join('')+'</div></fieldset>').join('');
  return '<section data-reading-kind="task12_18"><article class="reading-passage reading-text"><h2>'+h(set.title)+'</h2><div>'+readingText(set.task.text).replaceAll('\n','<br><br>')+'</div></article>'+questions+'</section>';
}
function trainingProgress(){
  if(!training)return '';
  const total=training.answers.length,answered=training.answers.filter((answer)=>answer!==null).length;
  return '<p class="reading-progress" role="status" aria-live="polite"><span>'+KIND_META[training.kind].heading+'</span><strong>'+answered+' из '+total+' полей заполнено</strong></p>';
}
function renderTraining(focusPositionIndex=null,animate=false){
  const item=training;if(!item)return;
  readingContentGeneration++;
  const technical=item.set.recordable===false;
  const answered=training.answers.filter((answer)=>answer!==null).length;
  setHeader(KIND_META[item.kind].heading,answered+' / '+training.answers.length,answered,training.answers.length,'Заполненные поля Reading');
  const technicalNote=technical?'<p class="reading-technical" role="status"><strong>Техническая тренировка.</strong> Она не входит в 60 комплектов, не записывается в прогресс и не влияет на ротацию.</p>':'';
  area().innerHTML='<section class="reading2 reading-practice'+(animate?' learning-view-enter':'')+'"><header class="reading-title"><p class="reading-kicker">'+(technical?'АВАРИЙНЫЙ OFFLINE FALLBACK':'ОТДЕЛЬНАЯ ТРЕНИРОВКА')+'</p><h2 class="learning-view-title">'+KIND_META[item.kind].heading+'</h2><p>'+h(item.set.title)+' · '+h(item.set.cefr||'технический')+'</p></header>'+technicalNote+trainingProgress()+taskMarkup(item.set,item.answers)
    +'<div class="reading-actions"><button class="reading-action reading-action--secondary" type="button" data-reading-action="hub">К каталогу</button></div></section>';
  setDock(readingPrimary('submit-training','Проверить ответы',item.answers.every((answer)=>answer!==null)?'':'disabled'));
  bindActions();
  if(Number.isInteger(focusPositionIndex))queueMicrotask(()=>focusPosition(item.kind,focusPositionIndex));
  else if(animate)focusViewHeading();
}
function answerLabel(set,index,value){
  if(value===null||value===undefined)return 'Нет ответа';
  if(set.kind==='task10')return String.fromCharCode(65+value)+'. '+set.task.headings[value];
  if(set.kind==='task11')return String.fromCharCode(65+value)+'. '+set.task.fragments[value];
  return (value+1)+'. '+set.task.questions[index].options[value];
}
function reviewMarkup(set,result,voice=null){
  return '<section class="reading-review-list" aria-label="Полный разбор">'+result.review.map((row,index)=>'<article class="reading-review reading-review--'+(row.correct?'correct':'wrong')+' '+(row.correct?'is-correct':'is-incorrect')+'" data-reading-review-row><header><span aria-hidden="true">'+(row.correct?'✓':'×')+'</span><h3>Позиция '+h(row.position)+' · '+(row.correct?'Верно':'Ошибка')+'</h3></header><dl><div><dt>Ответ ученика</dt><dd>'+h(answerLabel(set,index,row.userAnswer))+'</dd></div><div><dt>Правильный ответ</dt><dd>'+h(answerLabel(set,index,row.correctAnswer))+'</dd></div><div><dt>Цитата-доказательство</dt><dd class="reading-text">«'+rWordsHtml(row.evidence.quote)+'»</dd></div><div><dt>Объяснение</dt><dd>'+h(row.evidence.explanationRu)+'</dd></div></dl>'+(voice?voice.result.resultSlot(voice.set.qs[index],index):'')+'</article>').join('')+'</section>';
}
function reviewActions(hasErrors){
  return '<div class="reading-actions">'
    +(hasErrors?readingSecondary('first-error','Первая ошибка'):'')
    +readingSecondary('all-answers','Все ответы')+'</div>';
}
function renderTrainingResult(){
  const item=training,result=item?.result;if(!item||!result)return;
  const resultView=readingViewGeneration,resultContent=++readingContentGeneration,resultAuthority=item.authority;
  const durationMs=(item.finishedAt??Date.now())-item.startedAt,technical=item.set.recordable===false;
  const reviewTitle=item.kind==='task10'?'разбор задания 10':item.kind==='task11'?'разбор задания 11':'разбор заданий 12–18';
  const voiceSet=technical||item.fromHistory?null:readingModule.voiceSet(item.set);
  const voiceResult=voiceSet?prepareVoiceTutorContextResult({module:'reading',set:voiceSet,selections:item.answers}):null;
  const voice=voiceResult?{set:voiceSet,result:voiceResult}:null;
  setHeader('Разбор готов',result.rawScore+' / '+result.rawMaxScore,result.rawScore,result.rawMaxScore,'Результат Reading');
  const scoreCopy=technical?'<strong>Технический результат: '+result.rawScore+' из '+result.rawMaxScore+'.</strong> Официальная шкала и прогресс не применяются.':result.rawScore+' из '+result.rawMaxScore+' верных полей · '+result.officialScore+' из '+result.officialMaxScore+' первичных баллов · '+formatTime(durationMs);
  area().innerHTML='<section class="reading2 reading-result learning-view-enter"><header class="reading-title aisy-learning-feedback-head">'+rIllustration('explain')+'<h2 class="learning-view-title">'+reviewTitle.charAt(0).toUpperCase()+reviewTitle.slice(1)+'</h2><p>'+scoreCopy+'</p></header><p class="reading-notice" role="status" aria-live="polite">Разбор открыт после сдачи: ключи и доказательства теперь видны.</p>'+reviewActions(result.rawScore<result.rawMaxScore)+reviewMarkup(item.set,result,voice)+validationDetails()
    +'<div class="reading-actions"><button class="reading-action reading-action--secondary" type="button" data-reading-action="hub">К каталогу</button></div></section>';
  setDock(item.set.recordable===false?'':readingPrimary('repeat','Следующий комплект','data-kind="'+item.kind+'"'));
  bindActions();focusViewHeading();
  if(voiceResult)registerVoiceTutorContextResult(voiceResult,resultAuthority,()=>readingContentGeneration===resultContent&&readingRequestCurrent(resultView,resultAuthority)&&training===item&&item.result===result).catch((error)=>handleVoiceOwnerError(error,resultAuthority));
}
function handleVoiceOwnerError(error,authority){if((apiIsAuthorityFailure(error)||error?.code==='OWNER_CHANGED')&&authority)return invalidateLearningAuthority({owner:authority.username,ownerGeneration:authority.generation})}
function trainingEvidence(set,startedAt){
  const contract=readingModule.learningContract(set),id=crypto.randomUUID();
  return createLearningActivityEvidence({id,module:'reading',activityId:contract.activityId,mode:contract.mode,source:'catalog',startedAt,metadata:{
    readingProvenance:'canonical',readingSetId:contract.setId,readingSetRevision:contract.setRevision,
    readingKind:contract.kind,readingCefr:contract.cefr,readingContentRef:contract.contentRef,
    readingAttemptId:id,readingSlice:contract.kind==='task10'?'gist':'detail',readingIndependent:true,
  }});
}
function savedAnswerMetadata(answers,catalogRevision){
  return {readingAnswers:answers.map((answer)=>answer===null?'-':String(answer)).join(''),readingCatalogRevision:catalogRevision};
}
function chooseTrainingReplacement(draft,signal){
  const opener=document.activeElement,dialog=document.createElement('dialog');
  dialog.className='reading-dialog';
  dialog.setAttribute('aria-labelledby','reading-training-replace-title');
  dialog.setAttribute('aria-describedby','reading-training-replace-copy');
  const label=KIND_META[draft.kind]?.title;
  dialog.innerHTML='<h2 id="reading-training-replace-title">Есть незавершённая тренировка</h2>'
    +'<p id="reading-training-replace-copy">'+(label?h(label)+'. ':'')+'Можно продолжить с прежними ответами. Если начать новый комплект, они будут удалены.</p>'
    +'<div class="reading-actions">'
    +'<button type="button" class="reading-action" data-reading-action="continue-saved-training" autofocus>Продолжить прежнюю</button>'
    +'<button type="button" class="reading-action reading-action--danger" data-reading-action="replace-saved-training">Удалить ответы и начать новую</button>'
    +'<button type="button" class="reading-action" data-reading-action="cancel-training-replacement">Отмена</button></div>';
  return new Promise((resolve)=>{
    const finish=(choice)=>{
      if(closeTrainingReplacement!==cancel)return;
      closeTrainingReplacement=null;
      signal?.removeEventListener('abort',cancel);
      if(dialog.open)dialog.close();
      dialog.remove();
      if(readingRouteCurrent()&&opener?.isConnected)opener.focus({preventScroll:true});
      resolve(choice);
    };
    const cancel=()=>finish('cancel');
    closeTrainingReplacement=cancel;
    for(const [action,choice] of [['continue-saved-training','resume'],['replace-saved-training','replace'],['cancel-training-replacement','cancel']]){
      dialog.querySelector('[data-reading-action="'+action+'"]').addEventListener('click',()=>finish(choice));
    }
    dialog.addEventListener('cancel',(event)=>{event.preventDefault();cancel()});
    signal?.addEventListener('abort',cancel,{once:true});
    if(signal?.aborted){cancel();return}
    area().append(dialog);dialog.showModal();
  });
}
async function startTraining(kind,{technical=false,preferredCefr=null,adaptiveContentRef=null,planBlockKey=null,signal=null,authorityCurrent=null}={}){
  if(launchPending)return false;
  const launch={authority:ownerBinding(),viewGeneration:readingViewGeneration};launchPending=launch;
  try{
    const authority=launch.authority,request=launch.viewGeneration;
    const authorized=()=>!signal?.aborted&&readingRequestCurrent(request,authority)
      &&(typeof authorityCurrent!=='function'||authorityCurrent()===true);
    if(!authorized())return false;
    if(!await verifyLearningAccessForLaunch({signal}))return false;
    if(!authorized())return false;
    if(adaptiveContentRef&&!catalog&&loadingPromise){
      try{await loadingPromise}catch(_){return false}
      if(!authorized())return false;
    }
    if(!technical&&(!catalog||!KINDS.includes(kind)))return false;
    const initial=readDraft('short',authority),draft=initial.draft;
    if(planBlockKey&&draft?.planBlockKey===planBlockKey&&sameOwner(draft.owner,authority)){
      const assigned=catalog.sets.find((set)=>set.id===draft.set?.id&&set.revision===draft.set?.revision&&set.kind===kind);
      if(assigned&&readingModule.learningContract(assigned).contentRef===adaptiveContentRef)
        return restoreTrainingDraft({current:initial});
    }
    if(!technical&&draft?.phase==='question'&&sameOwner(draft.owner,authority)){
      const choice=await chooseTrainingReplacement(draft,signal);
      if(!authorized())return false;
      if(choice==='resume'){restoreTrainingDraft();return false}
      if(choice!=='replace')return false;
    }
    const owner=authority?.username,current=state();if(!authority||!owner||!current){renderOwnerError();return false}
    const pool=technical?[]:(adaptiveContentRef?catalog.sets.filter((item)=>item.kind===kind&&item.cefr===preferredCefr):catalog.sets);
    const set=technical?TECHNICAL_SET:readingModule.selectNextSet(pool,owner,learningProgress(owner,current).history,kind,{now:Date.now(),preferredCefr});
    if(!set)return false;
    if(adaptiveContentRef&&readingModule.learningContract(set).contentRef!==adaptiveContentRef)return false;
    if(!authorized())return false;
    const startedAt=Date.now();
    const item={owner,authority,kind,set,answers:emptyAnswers(kind,set),startedAt,planBlockKey,result:null,evidence:technical?null:trainingEvidence(set,startedAt)};
    if(!technical){
      const saved=await writeDraft(authority,'short',initial.revision,trainingSnapshot(item));
      if(!authorized())return false;
      if(!saved.ok){draftProblem('short',saved);return false}
      item.draftRevision=saved.revision;
      current.history=readingModule.rememberSelection(owner,current.history,kind,set,Date.now());save();
    }
    pauseFull();full=null;RE=null;
    training=item;
    RQ=kind==='task12_18'?training:null;
    renderTraining(null,true);
    return true;
  }finally{if(launchPending===launch)launchPending=null}
}
function reportTrainingResult(item){
  if(!item.evidence||item.evidence.reported)return;
  const {result,authority,startedAt,finishedAt,planBlockKey}=item;
  reportWrite={authority,promise:recordLearningActivityEvidence(item.evidence,{
    score:result.rawScore,maxScore:result.rawMaxScore,durationMs:Math.max(0,finishedAt-startedAt),
  },{planBlockKey}).catch(()=>false)};
}
function submitTraining(){
  const item=training;
  if(!item||item.result)return;
  const authority=item.authority;
  return afterDraftWrite(item,async()=>{
    if(item!==training||item.result||!sameOwner(authority,ownerBinding())||item.answers.includes(null))return false;
    const result=readingModule.scoreSet(item.set,item.answers),finishedAt=Date.now();
    if(item.set.recordable!==false){
      const evidence={...item.evidence,metadata:{...item.evidence.metadata,...savedAnswerMetadata(item.answers,catalog.revision)}};
      const saved=await writeDraft(authority,'short',item.draftRevision,trainingSnapshot({...item,result,finishedAt,evidence}));
      if(!sameOwner(authority,ownerBinding()))return false;
      if(!saved.ok){if(item===training)draftProblem('short',saved);return false}
      item.draftRevision=saved.revision;item.evidence=evidence;
      const owner=authority.username,current=state(),durationMs=Math.max(0,finishedAt-item.startedAt);
      const assistance=evidence.helpUsed?{dictionary:true}:{};
      current.history=readingModule.recordAttempt(owner,current.history,item.set,{
        attemptId:evidence.id,score:result.rawScore,maxScore:result.rawMaxScore,durationMs,attemptedAt:finishedAt,source:'catalog',assistance,
      });
      current.totals[item.kind].correct+=result.rawScore;current.totals[item.kind].total+=result.rawMaxScore;current.completedSets++;
      save({queueNow:true});rSync();
    }
    item.result=result;item.finishedAt=finishedAt;
    reportTrainingResult(item);
    if(item===training&&readingRouteCurrent())renderTrainingResult();
    return true;
  });
}
document.addEventListener?.('aisy:reading-dictionary-resolved',({detail})=>{
  if(!training?.evidence||training.result||training.evidence.helpUsed||!readingRouteCurrent()
    ||!sameOwner(training.authority,ownerBinding())||detail?.owner!==training.authority.username
    ||detail.ownerGeneration!==training.authority.generation||!area()?.contains(detail.trigger))return;
  const source=readingModule.sourceContextFromSets([training.set],detail.context);
  if(source?.readingProvenance!=='canonical')return;
  const item=training,authority=item.authority;
  void afterDraftWrite(item,async()=>{
    // Help is a fact about the same attempt, even if another tab just saved an answer.
    for(let retry=0;retry<3&&sameOwner(authority,ownerBinding());retry++){
      const {revision,draft}=readDraft('short',authority);
      if(draft?.phase!=='question'||draft.evidence?.id!==item.evidence.id||draft.evidence.helpUsed)return false;
      const evidence={...draft.evidence,helpUsed:true,metadata:{...draft.evidence.metadata,readingIndependent:false}};
      const saved=await writeDraft(authority,'short',revision,{...draft,evidence});
      if(saved.ok){
        if(item.draftRevision===revision){item.draftRevision=saved.revision;item.evidence=evidence}
        return true;
      }
      if(saved.reason!=='stale'){if(item===training)draftProblem('short',saved);return false}
    }
    return false;
  });
});

function renderFullIntro(){
  readingContentGeneration++;
  setHeader('Полный раздел 10–18','9 заданий · 20 полей',0,20,'Заполненные поля полного раздела Reading');
  area().innerHTML='<section class="reading2 learning-view-enter"><header class="reading-title aisy-learning-intro"><div class="aisy-learning-intro__copy"><h2 class="learning-view-title">Полный раздел 10–18</h2><p>Один канонический комплект каждого формата. Ответы и разбор откроются только после финальной сдачи.</p></div>'+rIllustration('reading','section','aisy-learning-intro__art')+'</header><section class="reading-intro-grid"><article><strong>9</strong><span>заданий с номерами 10–18</span></article><article><strong>20</strong><span>полей ответа: 7 + 6 + 7</span></article><article><strong>12</strong><span>максимум первичных баллов: 3 + 2 + 7</span></article></section><p class="reading-time-note"><strong>Рекомендация ФИПИ — 30 минут.</strong> Это ориентир внутри всей письменной части: Reading не завершается автоматически.</p>'+validationDetails()+'<div class="reading-actions"><button class="reading-action reading-action--secondary" type="button" data-reading-action="hub">К каталогу</button></div></section>';
  setDock(readingPrimary('start-full','Начать полный раздел'));
  bindActions();focusViewHeading();
}
function elapsedFull(item=full){return item?(item.submission?.durationMs??Math.max(0,item.attempt.durationMs+(item.resumedAt?Date.now()-item.resumedAt:0))):0}
function stopFullTimer(){if(fullTimer){clearInterval(fullTimer);fullTimer=null}}
function startFullTimer(){
  stopFullTimer();if(!full||full.result||full.submission)return;
  fullTimer=setInterval(()=>{const timer=document.getElementById('reading-full-timer');if(timer)timer.textContent=formatTime(elapsedFull())},1000);
}
function pauseFull(){
  const item=full;
  stopFullTimer();
  if(!item||item.result||item.submission||!sameOwner(item.authority,ownerBinding()))return;
  item.attempt.durationMs=elapsedFull(item);item.resumedAt=0;
  // Pausing an older view can update its clock only if that exact revision is still current.
  void window.EasyBoostStore.writeReadingDraft(item.authority,'full',item.draftRevision,fullSnapshot(item),{clockOnly:true});
}
function writeReadingProgress(authority,update){
  if(!S||!sameOwner(authority,ownerBinding()))return false;
  const store=window.EasyBoostStore;
  const local=store.loadLocal(authority.username,authority.generation);
  if(update(local)&&!store.saveLocal(authority.username,local,authority.generation))return false;
  for(const key of ['readingPilotDraft','readingFullProgress','readingPilot','readingTrainingDraft']){
    if(Object.hasOwn(local,key))S[key]=local[key];
  }
  return true;
}
function fullSnapshot(item){
  const draft=readingModule.serializeFullAttempt({...item.attempt,durationMs:elapsedFull(item)});
  if(item.submission)draft.submission=item.submission;
  return draft;
}
function editReadingDraft(item,kind,transform,render){
  const currentItem=()=>readingRouteCurrent()&&(kind==='full'?full:training)===item;
  return afterDraftWrite(item,()=>{
    if(item.staleDraft||!sameOwner(item.authority,ownerBinding())||item.result)return false;
    const snapshot=kind==='full'?fullSnapshot(item):trainingSnapshot(item);
    transform(snapshot);
    const finish=(saved)=>{
      if(!sameOwner(item.authority,ownerBinding()))return false;
      if(!saved.ok){
        if(saved.reason==='stale')item.staleDraft=true;
        if(currentItem()){
          if(saved.reason!=='stale')render();
          draftProblem(kind,saved);
        }
        return false;
      }
      item.draftRevision=saved.revision;
      if(kind==='full'){
        const {answers,currentKind,currentPosition,durationMs}=saved.draft;
        Object.assign(item.attempt,{answers,currentKind,currentPosition,durationMs});
        item.resumedAt=currentItem()?Date.now():0;
      }else{
        const {answers,position,evidence}=saved.draft;
        Object.assign(item,{answers,position,evidence});
      }
      if(currentItem()){
        render();
        if(['draft-error','draft-conflict'].includes(document.getElementById('r_network_state')?.dataset.networkState))setNetworkState();
      }
      return true;
    };
    if(kind==='short'&&item.set.recordable===false)return finish({ok:true,draft:snapshot});
    const stored=writeDraft(item.authority,kind,item.draftRevision,snapshot);
    return stored?.then?stored.then(finish):finish(stored);
  });
}
function overviewMarkup(){
  let offset=0;
  return '<nav class="reading-overview" aria-label="Обзор 20 полей ответа"><h2>Обзор полей</h2>'+KINDS.map((kind)=>{const values=full.attempt.answers[kind];const start=offset;offset+=values.length;return '<section><h3>'+KIND_META[kind].title+'</h3><div>'+values.map((answer,index)=>'<button type="button" data-reading-overview-field data-reading-action="jump-full" data-kind="'+kind+'" data-position="'+index+'" aria-label="'+KIND_META[kind].title+', поле '+(index+1)+': '+(answer===null?'не заполнено':'заполнено')+'" class="'+(answer===null?'is-empty':'is-answered')+'">'+(start+index+1)+'<span>'+(answer===null?'пусто':'есть')+'</span></button>').join('')+'</div></section>'}).join('')+'</nav>';
}
function fullNav(){
  const index=KINDS.indexOf(full.attempt.currentKind);
  return '<div class="reading-section-nav">'+(index>0?'<button class="reading-action reading-action--secondary" type="button" data-reading-action="full-kind" data-kind="'+KINDS[index-1]+'">Назад: '+KIND_META[KINDS[index-1]].title+'</button>':'<span></span>')
    +(index<KINDS.length-1?readingPrimary('full-kind','Дальше: '+KIND_META[KINDS[index+1]].title,'data-kind="'+KINDS[index+1]+'"'):readingPrimary('submit-full','Сдать раздел'))+'</div>';
}
function blankDialog(){
  const answered=KINDS.reduce((sum,kind)=>sum+full.attempt.answers[kind].filter((answer)=>answer!==null).length,0);
  return '<div class="reading-dialog-backdrop" data-reading-dialog hidden><section class="reading-dialog" role="dialog" aria-modal="true" aria-labelledby="reading-blank-title" aria-describedby="reading-blank-copy"><h2 id="reading-blank-title">В ответах есть пропуски</h2><p id="reading-blank-copy">Заполнено '+answered+' из 20 полей. После сдачи ответы нельзя изменить.</p><div class="reading-actions"><button class="reading-action reading-action--secondary" type="button" data-reading-action="cancel-submit">Вернуться к ответам</button><button class="reading-action reading-action--danger" type="button" data-reading-action="confirm-submit">Сдать с пропусками</button></div></section></div>';
}
function renderFullAttempt(restored=false,animate=false){
  closeReadingWordPopover(false);
  if(!full)return;
  readingContentGeneration++;
  if(!full.submission)full.resumedAt=full.resumedAt||Date.now();
  const kind=full.attempt.currentKind,set=full.attempt.section.sets[kind],answers=full.attempt.answers[kind];
  const answered=KINDS.reduce((sum,key)=>sum+full.attempt.answers[key].filter((answer)=>answer!==null).length,0);
  setHeader(KIND_META[kind].heading,answered+' / 20 полей',answered,20,'Заполненные поля полного раздела Reading');
  const restoredMarkup=restored?'<p class="reading-notice" role="status" aria-live="polite">Незавершённая попытка восстановлена</p>':'';
  area().innerHTML='<section class="reading2 reading-full'+(animate?' learning-view-enter':'')+'"><header class="reading-full-head"><div><p class="reading-kicker">ПОЛНЫЙ РАЗДЕЛ · '+KIND_META[kind].title+'</p><h2 class="learning-view-title">'+KIND_META[kind].heading+'</h2><p>Ответы сохраняются автоматически. Ключи и разбор до сдачи скрыты.</p></div><div><span>ФИПИ: ориентир 30:00</span><strong id="reading-full-timer" role="timer" aria-label="Затраченное время">'+formatTime(elapsedFull())+'</strong><small>Без автозавершения</small></div></header>'+restoredMarkup+'<div class="reading-workspace">'+overviewMarkup()+'<section class="reading-full-task">'+taskMarkup(set,answers,true)+'</section></div>'+blankDialog()+'</section>';
  const busy=submissionPending?.item===full;
  setDock(full.submission
    ?readingPrimary('retry-full-submit',busy?'Сохраняем сдачу…':'Повторить сохранение',busy?'disabled':'')
    :fullNav()+readingSecondary('hub','К каталогу'));
  bindActions();startFullTimer();
  if(Number.isInteger(full.attempt.currentPosition))queueMicrotask(()=>focusPosition(full.attempt.currentKind,full.attempt.currentPosition));
}
async function startFullAttempt(){
  if(launchPending)return false;
  const launch={authority:ownerBinding(),viewGeneration:readingViewGeneration};launchPending=launch;
  try{
    const authority=launch.authority,request=launch.viewGeneration;
    if(!authority||!readingRequestCurrent(request,authority))return false;
    if(!await verifyLearningAccessForLaunch())return false;
    if(!readingRequestCurrent(request,authority))return false;
    const owner=authority.username,current=state();if(!catalog||!current)return false;
    const initial=readDraft('full',authority);
    if(restoreDraft(initial))return true;
    const selected=readingModule.selectFullSection(catalog,owner,learningProgress(owner,current).history,{now:Date.now()});
    const now=Date.now();
    const attempt={id:'reading-full-'+(crypto.randomUUID?crypto.randomUUID():now),ownerId:owner,section:{catalogId:selected.catalogId,catalogRevision:selected.catalogRevision,sets:selected.sets},answers:Object.fromEntries(KINDS.map((kind)=>[kind,emptyAnswers(kind,selected.sets[kind])])),currentKind:'task10',currentPosition:0,startedAt:now,durationMs:0};
    const item={authority,attempt,resumedAt:now,result:null};
    const stored=await writeDraft(authority,'full',initial.revision,fullSnapshot(item));
    if(!readingRequestCurrent(request,authority))return false;
    if(!stored.ok){draftProblem('full',stored);return false}
    item.draftRevision=stored.revision;
    writeReadingProgress(authority,(local)=>{
      local.readingPilot=readingModule.migrateLegacyState(owner,local.readingPilot||local.read);
      local.readingPilot.history.lastSelected=selected.history.lastSelected;
      return true;
    });
    training=null;RQ=null;
    full=item;RE=full;
    renderFullAttempt(false,true);return true;
  }finally{if(launchPending===launch)launchPending=null}
}
function focusPosition(kind,position){
  const root=area()?.querySelector('[data-reading-kind="'+kind+'"]');
  const selected=full?.attempt?.answers?.[kind]?.[position]??training?.answers?.[position];
  const field=(kind==='task12_18'&&selected!==null&&selected!==undefined
    ?root?.querySelector('[data-reading-answer][data-position="'+position+'"][value="'+selected+'"]')
    :null)||root?.querySelector('[data-reading-answer][data-position="'+position+'"]');
  if(field){field.focus();field.scrollIntoView({block:'center',behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth'})}
}
function switchFullKind(kind,position=0){
  if(!full||full.submission||submissionPending?.item===full||!KINDS.includes(kind))return;
  return editReadingDraft(full,'full',(draft)=>{
    draft.currentKind=kind;draft.currentPosition=Math.max(0,Math.min(6,Number(position)||0));
  },()=>renderFullAttempt(false,true));
}
function requestFullSubmit(){
  if(!full||full.result||full.submission)return;
  if(full.draftWrite){
    const item=full;
    void item.draftWrite.then(()=>{if(full===item&&readingRouteCurrent())requestFullSubmit()});
    return;
  }
  const hidden=readingModule.scoreFullSection(full.attempt.section,full.attempt.answers,{submitted:false});
  if(hidden.answeredFields<20){
    const dialog=area().querySelector('[data-reading-dialog]');dialogReturnFocus=document.activeElement;dialog.hidden=false;
    dialogReturnParent=dialog.parentElement;const route=document.querySelector('#scr7 .learning-route');route?.append(dialog);
    Array.from((route||dialog.parentElement).children).forEach((child)=>{if(child!==dialog)child.inert=true});
    dialog.querySelector('button').focus();return;
  }
  void confirmFullSubmit();
}
function closeSubmitDialog(restoreFocus=true){
  const dialog=document.querySelector('#scr7 [data-reading-dialog]');if(!dialog||dialog.hidden!==false)return;
  dialog.hidden=true;Array.from(dialog.parentElement.children).forEach((child)=>{if(child!==dialog)child.inert=false});
  if(dialogReturnParent?.isConnected)dialogReturnParent.append(dialog);dialogReturnParent=null;
  if(dock())dock().inert=false;
  const fallback=dock()?.querySelector('[data-reading-action="submit-full"]');
  if(restoreFocus)(dialogReturnFocus?.isConnected?dialogReturnFocus:fallback)?.focus();dialogReturnFocus=null;
}
function handleBlankDialogKey(event){
  const dialog=event.currentTarget;if(dialog.hidden)return;
  if(event.key==='Escape'){event.preventDefault();closeSubmitDialog();return}
  if(event.key!=='Tab')return;
  const controls=Array.from(dialog.querySelectorAll('button:not(:disabled)'));if(!controls.length)return;
  const first=controls[0],last=controls[controls.length-1];
  if(event.shiftKey&&document.activeElement===first){event.preventDefault();last.focus()}
  else if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first.focus()}
}
async function sectionSliceId(owner,attemptId,slice){
  const name=new TextEncoder().encode(JSON.stringify([owner,attemptId,slice]));
  const input=new Uint8Array(SUBMISSION_NAMESPACE.length+name.length);
  input.set(SUBMISSION_NAMESPACE);
  input.set(name,SUBMISSION_NAMESPACE.length);
  const bytes=new Uint8Array(await crypto.subtle.digest('SHA-1',input));
  // UUID v5 gives each slice a stable ID on any tab that restores the same draft.
  bytes[6]=(bytes[6]&0x0f)|0x50;
  bytes[8]=(bytes[8]&0x3f)|0x80;
  const hex=Array.from(bytes.subarray(0,16),(value)=>value.toString(16).padStart(2,'0')).join('');
  return [hex.slice(0,8),hex.slice(8,12),hex.slice(12,16),hex.slice(16,20),hex.slice(20)].join('-');
}
function fullSubmissionRows(item,result){
  const {attempt,submission}=item;
  const {sets,catalogRevision}=attempt.section;
  const contract=readingModule.learningContract(sets.task10);
  const answerGroups={gist:attempt.answers.task10,detail:[...attempt.answers.task11,...attempt.answers.task12_18]};
  return result.historySlices.map((slice)=>{
    const gist=slice.slice==='gist';
    const metadata=gist?{
      readingSetId:contract.setId,readingSetRevision:contract.setRevision,readingKind:contract.kind,
      readingCefr:contract.cefr,readingContentRef:contract.contentRef,
    }:{
      readingSetRevision:catalogRevision,readingKind:'full_detail',readingCefr:'mixed',
      readingContentRef:'builtin:reading:full:detail:v1',
      readingSetRefs:[sets.task11,sets.task12_18].map(({id,revision})=>id+'@'+revision).join('|'),
    };
    return {
      id:submission.ids[slice.slice],module:'reading',activityId:slice.activityId,
      score:slice.score,maxScore:slice.maxScore,durationMs:slice.durationMs,
      metadata:{
        ...metadata,mode:gist?'reading_headings':'reading_detail',source:'catalog',helpUsed:false,hintsUsed:0,
        readingProvenance:'canonical',readingAttemptId:attempt.id,readingSlice:slice.slice,readingIndependent:slice.independent,
        ...savedAnswerMetadata(answerGroups[slice.slice],catalogRevision),
        ...(result.complete?{rewardKind:'full_section',rewardSessionId:attempt.id}:{readingIncomplete:true}),
      },
    };
  });
}
async function confirmFullSubmit(){
  const item=full,authority=ownerBinding();
  if(!item||item.result&&!item.awaitingReceipt||submissionPending?.item===item||!sameOwner(item.authority,authority))return false;
  const submitDialog=document.querySelector('#scr7 [data-reading-dialog]');if(submitDialog?.hidden===false)closeSubmitDialog();
  const operation={item};
  submissionPending=operation;
  const canRender=()=>full===item&&readingRouteCurrent()&&sameOwner(authority,ownerBinding());
  let safelyStaged=false;
  stopFullTimer();
  try{
    if(item.draftWrite)await item.draftWrite;
    if(!canRender()||item.staleDraft)return false;
    if(!item.submission){
      const durationMs=elapsedFull(item);
      const submittedAt=Date.now();
      const [gist,detail]=await Promise.all(['gist','detail'].map((slice)=>sectionSliceId(authority.username,item.attempt.id,slice)));
      if(!canRender())return false;
      const submission={
        ownerGeneration:authority.generation,durationMs,
        submittedAt,ids:{gist,detail},
      };
      const stored=await writeDraft(authority,'full',item.draftRevision,{...fullSnapshot(item),durationMs,submission});
      if(!stored.ok){
        if(canRender()&&stored.reason==='stale')draftConflict('full');
        return false;
      }
      if(!sameOwner(authority,ownerBinding()))return false;
      item.draftRevision=stored.revision;item.submission=stored.draft.submission;
    }
    item.resumedAt=0;
    if(canRender()&&!item.result){
      renderFullAttempt();
      setNetworkState('saving','Сохраняем обе части работы на этом устройстве.');
    }
    const {durationMs}=item.submission;
    const result=readingModule.scoreFullSection(item.attempt.section,item.attempt.answers,{
      durationMs,submitted:true,attemptId:item.attempt.id,
    });
    const rows=fullSubmissionRows(item,result);
    const staged=await stageReadingSection(rows,{ownerBinding:authority});
    if(!sameOwner(authority,ownerBinding())||staged.queued!==true)return false;
    safelyStaged=true;
    item.result=result;item.awaitingReceipt=true;
    if(canRender()){setNetworkState();renderFullResult()}
    const attemptId=item.attempt.id;
    const sending=flushStagedReadingSection(attemptId,{ownerBinding:authority});
    reportWrite={authority,promise:sending.catch(()=>false)};
    const delivered=await sending;
    if(!sameOwner(authority,ownerBinding()))return false;
    if(delivered?.status!=='confirmed'){
      if(canRender()&&delivered?.code==='READING_LEGACY_PARTIAL_CONFLICT'){
        setNetworkState('error','Сервер хранит только часть прежней сдачи. Ответы остались на этом устройстве.');
      }
      return false;
    }
    const receipt=delivered.receipt;
    const accepted=fullWorkAttempt(receipt.work);
    if(!accepted||accepted.id!==attemptId)return false;
    const differs=receipt.conflict||KINDS.some((kind)=>
      JSON.stringify(item.attempt.answers[kind])!==JSON.stringify(accepted.answers[kind])
      ||item.attempt.section.sets[kind].id!==accepted.section.sets[kind].id
      ||item.attempt.section.sets[kind].revision!==accepted.section.sets[kind].revision);
    if(!writeReadingProgress(authority,(local)=>{
      if((receipt.readingFullProgress?.completedSections??-1)>=(local.readingFullProgress?.completedSections??-1)){
        local.readingFullProgress=receipt.readingFullProgress;
      }
      return true;
    }))return false;
    const current=readDraft('full',authority);
    if(current.draft?.id===attemptId){
      const cleared=await writeDraft(authority,'full',current.revision,null);
      if(!cleared.ok&&readDraft('full',authority).draft?.id===attemptId)return false;
    }
    item.attempt=accepted;
    item.result=readingModule.scoreFullSection(accepted.section,accepted.answers,{durationMs:accepted.durationMs,submitted:true});
    item.conflictingReceipt=differs;
    item.awaitingReceipt=false;
    item.fromHistory=receipt.duplicate||differs;
    void ackStagedReadingSection(attemptId,{ownerBinding:authority}).catch(()=>false);
    return true;
  }catch(_){
    return false;
  }finally{
    if(submissionPending===operation)submissionPending=null;
    if(canRender()){
      if(safelyStaged){if(!item.awaitingReceipt)setNetworkState();renderFullResult()}
      else if(!item.result){
        renderFullAttempt();
        setNetworkState('error','Не удалось сохранить сдачу на устройстве. Введённые ответы остаются открыты. Повторите попытку перед закрытием.');
      }
    }
  }
}
function renderFullResult(){
  const result=full?.result;if(!result)return;
  const resultAttempt=full,resultView=readingViewGeneration,resultContent=++readingContentGeneration,resultAuthority=resultAttempt.authority;
  const voice={};
  if(!full.fromHistory&&!full.awaitingReceipt)for(const kind of KINDS){
    const set=readingModule.voiceSet(full.attempt.section.sets[kind]);
    const voiceResult=prepareVoiceTutorContextResult({module:'reading',set,selections:full.attempt.answers[kind]});
    if(voiceResult)voice[kind]={set,result:voiceResult};
  }
  const status=full.awaitingReceipt?'Сдача ожидает подтверждения':result.complete?'Полный раздел завершён':'Раздел сдан с пропусками';
  setHeader(status,result.officialScore+' / 12',result.officialScore,12,'Результат полного раздела Reading');
  const perKind=KINDS.map((kind)=>'<li><span>'+KIND_META[kind].title+'</span><strong>'+result.perKind[kind].officialScore+' / '+result.perKind[kind].officialMaxScore+' балла · '+result.perKind[kind].rawScore+' / '+result.perKind[kind].rawMaxScore+' полей</strong></li>').join('');
  const reviews=KINDS.map((kind)=>reviewMarkup(full.attempt.section.sets[kind],result.perKind[kind],voice[kind])).join('');
  const reviewNotice=full.awaitingReceipt?'Предварительный разбор. Ответы сохранены на устройстве. Сервер ещё не подтвердил сдачу.'
    :result.complete?'Разбор всех 20 полей открыт после финальной сдачи.':'С пропусками. Все 20 полей доступны для разбора. Работа учитывается в истории, освоение не засчитывается.';
  const conflict=full.conflictingReceipt?'<p class="reading-notice" role="status" data-reading-full-conflict>Уже принята другая версия ответов. Здесь показана первая версия, сохранённая сервером. Этот повтор не меняет прогресс и награды.</p>':'';
  area().innerHTML='<section class="reading2 reading-result learning-view-enter"><header class="reading-title aisy-learning-feedback-head">'+rIllustration('explain')+'<h2 class="learning-view-title">Результат полного раздела</h2><p><strong>'+result.officialScore+' из 12 первичных баллов</strong> · '+result.rawScore+' из 20 верных полей · '+formatTime(result.durationMs)+'</p><small>Это учебное воспроизведение шкалы раздела, не прогноз итогового тестового балла ЕГЭ.</small></header>'+conflict+'<ul class="reading-score-list">'+perKind+'</ul><p class="reading-notice" role="status" aria-live="polite">'+reviewNotice+'</p>'+reviewActions(result.rawScore<result.rawMaxScore)+reviews+validationDetails()+'<div class="reading-actions"><button class="reading-action reading-action--secondary" type="button" data-reading-action="hub">К каталогу</button></div></section>';
  setDock(full.awaitingReceipt
    ?readingPrimary('retry-full-submit','Повторить отправку',submissionPending?.item===full?'disabled':'')
    :readingPrimary('full-intro','Новый полный раздел'));
  bindActions();focusViewHeading();KINDS.forEach((kind)=>{if(voice[kind]?.result)registerVoiceTutorContextResult(voice[kind].result,resultAuthority,()=>readingContentGeneration===resultContent&&readingRequestCurrent(resultView,resultAuthority)&&full===resultAttempt&&resultAttempt.result===result).catch((error)=>handleVoiceOwnerError(error,resultAuthority))});
}
function savedWorkEntries(work){
  if(!catalog||work?.catalogRevision!==catalog.revision||!Array.isArray(work.sets))return null;
  const entries=work.sets.map((ref)=>({
    set:catalog.sets.find((set)=>set.id===ref.id&&set.revision===ref.revision&&set.kind===ref.kind),answers:ref.answers,
  }));
  return entries.every(({set,answers})=>set&&Array.isArray(answers))?entries:null;
}
function fullWorkAttempt(work,entries=savedWorkEntries(work)){
  if(entries?.length!==KINDS.length||!KINDS.every((kind)=>entries.some(({set})=>set.kind===kind)))return null;
  const sets=Object.fromEntries(entries.map(({set})=>[set.kind,set]));
  const answers=Object.fromEntries(entries.map(({set,answers:choices})=>[set.kind,choices]));
  const section={catalogId:catalog.id,catalogRevision:catalog.revision,sets};
  return {id:work.attemptId,section,answers,durationMs:work.durationMs};
}
function openSavedWork(work,authority){
  if(!work||!catalog)return;
  const entries=savedWorkEntries(work);
  if(!entries){
    toast('Комплект из сохранённой работы больше недоступен. Результат остаётся в истории.');
    return;
  }
  if(entries.length===1){
    const [{set,answers}]=entries;
    full=null;RE=null;
    training={authority,kind:set.kind,set,answers,startedAt:0,finishedAt:work.durationMs,
      result:readingModule.scoreSet(set,answers),fromHistory:true};
    RQ=set.kind==='task12_18'?training:null;
    renderTrainingResult();
    return;
  }
  const attempt=fullWorkAttempt(work,entries);
  if(!attempt)return;
  training=null;RQ=null;
  full={authority,attempt,fromHistory:true,result:readingModule.scoreFullSection(attempt.section,attempt.answers,{submitted:true,durationMs:work.durationMs})};RE=full;
  renderFullResult();
}
function restoreDraft(current=readDraft('full')){
  const snapshot=current.draft;
  if(!snapshot)return false;
  const authority=ownerBinding();
  if(!authority)return false;
  const restored=readingModule.restoreFullAttempt(snapshot,catalog,authority.username);
  if(!restored.ok){
    notice='Сохранённая попытка устарела или принадлежит другому аккаунту. Начните новый раздел.';
    return false;
  }
  training=null;RQ=null;
  if(navigator.onLine!==false)setNetworkState();
  const saved=snapshot.submission;
  const submission=saved?.ownerGeneration===authority.generation&&Number.isSafeInteger(saved.submittedAt)
    &&saved.submittedAt>=restored.attempt.startedAt&&saved.durationMs===restored.attempt.durationMs
    &&SUBMISSION_ID.test(saved.ids?.gist||'')&&SUBMISSION_ID.test(saved.ids?.detail||'')
    &&saved.ids.gist!==saved.ids.detail?saved:null;
  full={authority,attempt:restored.attempt,resumedAt:submission?0:Date.now(),result:null,submission,draftRevision:current.revision};
  RE=full;renderFullAttempt(true,true);
  if(submission)void confirmFullSubmit();
  return true;
}
function hasTwoDrafts(){return S.readingTrainingDraft?.phase==='question'&&Boolean(S.readingPilotDraft)}
function restoreReadingView(){
  const savedFull=readDraft('full'),savedShort=readDraft('short');
  if(savedFull.draft?.submission&&restoreDraft(savedFull))return;
  if(hasTwoDrafts()){renderHub();return}
  if(!restoreTrainingDraft({activeOnly:true,current:savedShort})&&!restoreDraft(savedFull))renderHub();
}
async function initReading(force=false){
  void prepareLearningActivityRecording().catch(()=>{});
  document.getElementById('frame')?.classList.add('reading-expanded');
  const request=++readingViewGeneration,authority=ownerBinding(),owner=authority?.username;
  if(!owner){renderOwnerError();return}
  if(training&&!sameOwner(training.authority,authority)){training=null;RQ=null}
  if(full&&!sameOwner(full.authority,authority)){stopFullTimer();full=null;RE=null}
  if(catalog&&!force){restoreReadingView();return}
  renderLoading();
  if(force)catalog=null;
  if(!loadingPromise)loadingPromise=readingModule.loadPilotCatalog().then((loaded)=>{catalog=readingModule.validateCatalog(loaded);return catalog}).finally(()=>{loadingPromise=null});
  try{
    await loadingPromise;if(!readingRequestCurrent(request,authority))return;
    if(navigator.onLine===false)setNetworkState('cache-ready','Офлайн: каталог Reading загружен из кэша устройства.');
    restoreReadingView();
  }catch(_){if(readingRequestCurrent(request,authority)){catalog=null;renderCatalogError()}}
}
function focusReview(selector){
  const target=area()?.querySelector(selector);
  if(!target)return;
  target.tabIndex=-1;
  target.focus({preventScroll:true});
  target.scrollIntoView({block:'start',inline:'nearest'});
}
function bindActions(){
  const host=area();if(!host)return;
  [host,dock()].filter(Boolean).forEach((actionHost)=>actionHost.querySelectorAll('[data-reading-action]').forEach((button)=>button.addEventListener('click',()=>{
    const action=button.dataset.readingAction,kind=button.dataset.kind,position=Number(button.dataset.position)||0;
    if(action==='retry')initReading(true);else if(action==='retry-report')loadReadingReport();else if(action==='technical')startTraining('task10',{technical:true});else if(action==='training'||action==='repeat')startTraining(kind);
    else if(action==='hub')renderHub();else if(action==='resume-training')restoreTrainingDraft();else if(action==='submit-training')submitTraining();else if(action==='full-intro')renderFullIntro();else if(action==='resume-full'){if(!restoreDraft())renderHub()}else if(action==='start-full')startFullAttempt();
    else if(action==='first-error')focusReview('.reading-review--wrong h3');else if(action==='all-answers')focusReview('.reading-review-list');
    else if(action==='full-kind'||action==='jump-full')switchFullKind(kind,position);else if(action==='submit-full')requestFullSubmit();else if(action==='cancel-submit')closeSubmitDialog();else if(action==='confirm-submit'||action==='retry-full-submit')void confirmFullSubmit();
  })));
  host.querySelector('[data-reading-dialog]')?.addEventListener('keydown',handleBlankDialogKey);
  host.querySelectorAll('[data-reading-answer]').forEach((field)=>field.addEventListener('change',()=>{
    const kind=field.dataset.kind,index=Number(field.dataset.position),value=field.value===''?null:Number(field.value);
    if(full&&!full.result){
      if(full.submission||submissionPending?.item===full)return;
      void editReadingDraft(full,'full',(draft)=>{
        if(kind==='task12_18')draft.answers[kind][index]=value;
        else draft.answers[kind]=readingModule.selectUnique(draft.answers[kind],index,value);
        draft.currentKind=kind;draft.currentPosition=index;
      },()=>renderFullAttempt());
    }
    else if(training&&!training.result){
      void editReadingDraft(training,'short',(draft)=>{
        if(kind==='task12_18')draft.answers[index]=value;
        else draft.answers=readingModule.selectUnique(draft.answers,index,value);
        draft.position=index;
      },()=>renderTraining(index));
    }
  }));
}

function rHub(){renderHub()}
function rHl(){return startTraining('task10')}
function rGp(){return startTraining('task11')}
function rQs(){return startTraining('task12_18')}
async function launchReadingPractice(kind,cefr,contentRef,{signal=null,authorityCurrent=null,adaptiveBinding=null}={}){
  const parsed=readingModule.parseAdaptiveContentRef(contentRef);
  const planBlockKey=adaptiveBinding?adaptiveBlockKey(adaptiveBinding):null;
  if(!parsed||parsed.kind!==kind||parsed.cefr!==cefr||(adaptiveBinding&&!planBlockKey))return false;
  return await startTraining(kind,{preferredCefr:cefr,adaptiveContentRef:contentRef,planBlockKey,signal,authorityCurrent})===true;
}
function rExam(){renderFullIntro()}
function rExamStart(){return startFullAttempt()}

/* Existing word-saving seam: context remains owner data and never enters the Reading catalog. */
async function r_add(status){
  const selected=readingDictionarySelection(),authority=currentOwnerBinding();
  if(!selected||!authority||selected.owner!==authority.username||selected.ownerGeneration!==authority.generation||!['learn','know'].includes(status)||!S)return;
  const lookupState=document.getElementById('r_pop')?.dataset.lookupState;
  if(!['online','builtin'].includes(lookupState))return;
  const word=normalizeVocabularyWord(selected.word),id=personalVocabularyCardId(word);if(!id)return;
  const currentCards=normalizePersonalVocabularyCards(S.personalWords||[]);
  if(currentCards.length>=500&&!currentCards.some((card)=>card.id===id)){
    toast('В личном словаре уже 500 слов. Новое слово не добавлено.');return;
  }
  let translation=(document.getElementById('r_tr')?.textContent||'').replace(' · офлайн-словарь','').trim();
  if(!translation||translation.length>240)translation='';
  const pronunciation=(document.getElementById('r_ipa')?.textContent||'').trim();
  const known=EGE_WORDS.find((item)=>wBase(item.w)===word&&(item.provenance==='core'||(!item.provenance&&Number(item.t)!==0)));
  const contextText=selected.context||String(document.getElementById('r_card')?.textContent||'').trim().slice(0,600);
  const activeSets=training?.set?[training.set]:(full?.attempt?.section?.sets?KINDS.map((kind)=>full.attempt.section.sets[kind]):[]);
  const context=readingModule.sourceContextFromSets(activeSets,contextText);if(!context)return;
  try{
    const [card]=upsertReadingVocabularyCard([],{word,translation:translation||null,pronunciation:pronunciation||known?.ipa||null,partOfSpeech:known?.p||null,level:known?.level||null,context});
    const saved=await saveDictionaryWordEdit({card,status,readded:selected.readded,observedRevision:selected.observedRevision});
    if(saved===null)return;
    if(!saved)throw new Error('SAVE_FAILED');
  }catch(_){toast('Не удалось сохранить слово. Попробуй ещё раз.');return;}
  toast(status==='know'?'Отмечено как знакомое · самооценка':'Слово добавлено на устройство; синхронизация продолжается.');closeReadingWordPopover();wSync();
}

let lastDictionaryVisit=null;
function openReadingDictionary(){
  const authority=ownerBinding(),content=area();
  if(!authority||!readingRouteCurrent()||!content)return;
  const scrollTop=content.scrollTop;
  const trigger=closeReadingWordPopover(false);
  if(!trigger?.matches('#r_area .reading-word'))return;
  showReadingDictionary({authority,trigger,content,scrollTop});
}
function showReadingDictionary(visit){
  if(!visit?.trigger.isConnected||!readingRouteCurrent()||!sameOwner(visit.authority,ownerBinding()))return false;
  dictionaryReturn=visit;
  const cancel=()=>{if(dictionaryReturn===visit)dictionaryReturn=null};
  return Boolean(nav('scr2',()=>{
    lastDictionaryVisit=visit;
    window.wShowMyWords();
  },{
    backToPreviousLabel:'Назад к тексту',
    beforeCommit:()=>dictionaryReturn===visit&&readingRouteCurrent()&&sameOwner(visit.authority,ownerBinding()),
    onCancel:cancel,onFailure:cancel,
  }));
}
registerReadingDictionaryHistory(()=>showReadingDictionary(lastDictionaryVisit));
window.EasyBoostReadingDictionaryBack=()=>{
  if(cur()!=='scr2'||!dictionaryReturn||!sameOwner(dictionaryReturn.authority,ownerBinding()))return false;
  back();return true;
};
document.getElementById('r_pop_dictionary')?.addEventListener('click',openReadingDictionary);

registerRouteHook((id,previous)=>{
  const frame=document.getElementById('frame');
  const visit=dictionaryReturn;
  if(id==='scr7'){
    dictionaryReturn=null;
    if(previous==='scr2'&&visit?.trigger.isConnected&&sameOwner(visit.authority,ownerBinding())){
      frame?.classList.add('reading-expanded');
      visit.content.scrollTop=visit.scrollTop;
      visit.trigger.focus({preventScroll:true});
      return;
    }
    initReading();
  }else{
    const goingToDictionary=id==='scr2'&&previous==='scr7'&&visit&&sameOwner(visit.authority,ownerBinding());
    closeTrainingReplacement?.();
    readingViewGeneration++;reportRequestId++;launchPending=null;closeReadingWordPopover(false);closeSubmitDialog(false);frame?.classList.remove('reading-expanded');pauseFull();
    if(!goingToDictionary){dictionaryReturn=null;lastDictionaryVisit=null;setDock();setNetworkState()}
  }
});
registerScreenGenerator('scr7',()=>initReading(true));
window.addEventListener?.('online',()=>{
  if(full?.awaitingReceipt&&readingRouteCurrent())void confirmFullSubmit();
});
registerAuthorityReset((authority)=>{
  if(authority?.owner===dictionaryReturn?.authority.username&&authority?.ownerGeneration===dictionaryReturn?.authority.generation)dictionaryReturn=null;
  if(authority?.owner===lastDictionaryVisit?.authority.username&&authority?.ownerGeneration===lastDictionaryVisit?.authority.generation)lastDictionaryVisit=null;
  const active=training?.authority||full?.authority||launchPending?.authority;
  if(!active||authority?.owner!==active.username||authority?.ownerGeneration!==active.generation)return;
  closeTrainingReplacement?.();
  readingViewGeneration++;reportRequestId++;closeSubmitDialog(false);stopFullTimer();training=null;full=null;RE=null;RQ=null;launchPending=null;setDock();setNetworkState();
});

export {RE,RQ,hasActiveReadingPractice,initReading,launchReadingPractice,rExam,rExamStart,rGp,rHl,rHub,rQs,r_add};
