import {renderGrammarMissionAlbum} from '../grammar-mission-album.js';
/*
 * Экран «Слова» (scr2). Раздел 6.1 ТЗ обещает словарные карточки и интервальное повторение без
 * сети. Этот экран лениво загружается из install-cache при первом открытии без сети.
 *
 * Словарь ЕГЭ, SRS-бухгалтерия и сводка для плитки главного экрана остались в оболочке: их числа
 * нужны сразу после входа, когда этот чанк ещё не загружен. Здесь — только сам экран.
 */
import {back,backToPreviousLabel,captureNavigation,registerRouteHook,show} from '../router.js';
import {adaptiveBlockKey} from '../adaptive-activity-contract.js';
import {illustrationMarkup,setIllustration} from '../aisy-illustrations.js';
import {wSpeak,subscribeWordSpeech,getWordSpeechState,stopWordSpeech} from '../tts.js';
import {savePracticeVocabularyCard} from '../vocabulary-personal-practice.js';
import {clarifyVocabularyQueue,clarifyVocabularySnapshot,createVocabularySnapshot,restoreVocabularySnapshot,vocabularySnapshotCatalog} from '../vocabulary-runner.js';
import {completeAdaptiveModuleActivity} from '../adaptive-session-loader.js';
import {createVocabularySessionView} from '../vocabulary-session-view.js';
import {reviewedVocabularyContent} from '../vocabulary-reviewed-content.js';
import {VOCABULARY_CORE_CORRECTIONS,shouldUseLegacyVocabularyCatalog} from '../vocabulary-core-corrections.js';
import {
  appendVocabularySessionHistory,buildVocabularyModuleAttempt,buildVocabularyQueue,buildVocabularyRecognitionOptions,
  buildVocabularyTrend,composeVocabularySession,deriveVocabularyState,gradeVocabularyAnswer,
  migrateVocabularyProgress,normalizeVocabularyWord,personalVocabularyCardId,reinsertVocabularyFailure,
  summarizeVocabularySession,
} from '../vocabulary-domain.js';
import {
  EGE_WORDS,S,SRV,TOKEN,apiGet,apiResponseOwner,canQueueVocabularyAttempt,currentOwnerBinding,deletePersonalReadingWord,generateAiContent,queueVocabularyCompletion,registerAuthorityReset,registerScreenGenerator,save,
  srsRecordVocabularyOutcome,syncModuleAttempt,toast,todayStr,trWord,ui,wBase,wMergeAi,wMigrate,wStats,wSync,wordModule,
} from '../app.js';

/* ===== WORDS v2: SRS-словарь ЕГЭ ===== */
const W_TOPICS={0:'ИИ-набор',1:'Семья и отношения',2:'Образование',3:'Работа и карьера',4:'Путешествия',5:'Природа и экология',6:'Наука и технологии',7:'Здоровье и спорт',8:'Культура и досуг',9:'Общество и СМИ',10:'Город и покупки'};
const W_POS={n:'СУЩЕСТВИТЕЛЬНОЕ',v:'ГЛАГОЛ',adj:'ПРИЛАГАТЕЛЬНОЕ',adv:'НАРЕЧИЕ',ph:'ФРАЗОВЫЙ ГЛАГОЛ',id:'ВЫРАЖЕНИЕ'};
const W_STATE_LABELS={new:'Новое',learning:'Изучаю',review:'Повторяю',strong:'Уверенно'};
const W_PROVENANCE_LABELS={core:'Словарь Aisy',personal:'Личное слово',generated:'Сгенерированное',unknown:'Источник не указан'};
let WQ=[],WI=0,WDONE=0,WCORRECT=0,W_ADAPTIVE_MODE=null,W_ADAPTIVE_ACTIVITY=null,W_ADAPTIVE_REPORTED=false;
let W_PLAN_BLOCK_KEY=null;
let W_VIEW='home',W_LIBRARY_SCROLL=0,W_DETAIL_RETURN_WORD='';
let W_EVENTS=[],W_REPEAT_COUNTS={},W_PENDING_ANSWER='',W_PENDING_RESULT=null,W_SUMMARY_SAVED=false,W_LAST_SUMMARY=null;
let W_SELECTED_CHOICE='',W_SELECTED_RATING='';
let W_TASK_HINTED=false;
let W_SESSION_ATTEMPT_ID='',W_SESSION_OWNER=null,W_SESSION_STARTED_AT=0,W_MODULE_ATTEMPT_REPORTED=false;
let W_SESSION_VIEW=null;
let W_TASK_TOKEN=0,W_TASK_COMMITTED=new Set(),W_TASK_ADVANCED=new Set(),W_TASK_REVIEWED=new Set();
let W_REPORT_GENERATION=0;
let W_REWARDS_SEQUENCE=0;
let W_ALBUM_SEQUENCE=0;
let W_ALBUM_RETURN='scr2';
let W_RESTORING=false;
let W_START_PENDING=false;
let W_REPORT_PENDING=null;
function wSameOwner(left,right){return Boolean(left&&right&&left.username===right.username&&left.generation===right.generation)}
function wAttemptId(){return globalThis.crypto&&typeof globalThis.crypto.randomUUID==='function'
  ?globalThis.crypto.randomUUID():('00000000-0000-4000-8000-'+Date.now().toString(16).padStart(12,'0').slice(-12))}
function wArea(){return document.getElementById('w_area')}
function wKeepInputVisible(){const input=document.getElementById('w_session_input'),area=wArea();
  if(!input||!area||document.activeElement!==input||!document.getElementById('scr2')?.classList.contains('on'))return;
  const inputBox=input.getBoundingClientRect(),areaBox=area.getBoundingClientRect();
  if(inputBox.bottom>areaBox.bottom-16)area.scrollTop+=inputBox.bottom-areaBox.bottom+16;
  else if(inputBox.top<areaBox.top+8)area.scrollTop-=areaBox.top+8-inputBox.top;
}
function wScheduleInputVisibility(){requestAnimationFrame(wKeepInputVisible)}
window.addEventListener('resize',wScheduleInputVisibility);
window.visualViewport?.addEventListener('resize',wScheduleInputVisibility);
document.addEventListener('focusin',function(event){if(event.target?.id==='w_session_input')wScheduleInputVisibility()});
function wStateIllustration(host,scene,size='small'){
  if(!host||typeof host.prepend!=='function'||typeof setIllustration!=='function')return;
  var art=document.createElement('div');art.className='aisy-learning-state-art'+(size==='section'?' aisy-learning-state-art--section':'');
  setIllustration(art,scene,{size:size});host.prepend(art);
}
function wDock(){return document.getElementById('w_action_dock')}
function wSetPrimaryAction(label,handler,disabled){var dock=wDock();if(!dock)return;
  if(!label){dock.replaceChildren();dock.hidden=true;return}
  dock.hidden=false;dock.innerHTML='<button id="w_primary_action" type="button" class="aisy-button vocab-primary" aria-label="'+ui.escapeHtml(label)+'" '
    +(disabled?'disabled aria-disabled="true" ':'')+'onclick="'+handler+'">'+ui.escapeHtml(label)+'</button>'}
function wFocusPrimaryAction(){requestAnimationFrame(function(){var action=document.getElementById('w_primary_action');if(action)action.focus({preventScroll:true})})}
function wTokenCurrent(token){return Number(token)===W_TASK_TOKEN&&wSameOwner(W_SESSION_OWNER,currentOwnerBinding())}
function wClaimCommit(token){if(!wTokenCurrent(token)||W_TASK_COMMITTED.has(Number(token)))return false;
  W_TASK_COMMITTED.add(Number(token));return true}
function wClaimAdvance(token){if(!wTokenCurrent(token)||W_TASK_ADVANCED.has(Number(token)))return false;
  W_TASK_ADVANCED.add(Number(token));return true}
function wClaimReview(token){if(!wTokenCurrent(token)||W_TASK_REVIEWED.has(Number(token)))return false;
  W_TASK_REVIEWED.add(Number(token));return true}
function wRenderNetworkState(){var state=document.getElementById('w_network_state');if(!state)return;
  var offline=navigator.onLine===false;state.hidden=!offline;
  state.textContent=offline?'Нет сети. Загруженные слова и ответы останутся на устройстве; синхронизация продолжится после подключения.':''}
function hasActiveVocabularyPractice(){return W_VIEW==='practice'&&WQ.length>WI&&wSameOwner(W_SESSION_OWNER,currentOwnerBinding())}
function wNeedsPlanSummary(snapshot){return snapshot?.phase==='summary'&&Boolean(snapshot.planBlockKey)&&!snapshot.moduleAttemptReported}
function wStoredSession(){var snapshot=S?restoreVocabularySnapshot(S.vocabularyRunner,{owner:currentOwnerBinding(),catalog:wPracticeCatalog()}):null;
  return snapshot?.phase==='summary'&&!wNeedsPlanSummary(snapshot)?null:snapshot}
function wPersistSession(){
  if(W_RESTORING||W_VIEW!=='practice'||!S||!W_SESSION_ATTEMPT_ID||!wSameOwner(W_SESSION_OWNER,currentOwnerBinding()))return false;
  var snapshot=createVocabularySnapshot({sessionId:W_SESSION_ATTEMPT_ID,startedAt:W_SESSION_STARTED_AT,
    queue:WQ,index:WI,events:W_EVENTS,repeatCounts:W_REPEAT_COUNTS,phase:wArea()?.dataset.sessionPhase||'task',
    inputAnswer:document.getElementById('w_session_input')?.value??W_PENDING_ANSWER,
    selectedChoice:W_SELECTED_CHOICE,selectedRating:W_SELECTED_RATING,pendingResult:W_PENDING_RESULT,
    committed:W_TASK_COMMITTED.has(W_TASK_TOKEN),reviewed:W_TASK_REVIEWED.has(W_TASK_TOKEN),
    summarySaved:W_SUMMARY_SAVED,moduleAttemptReported:W_MODULE_ATTEMPT_REPORTED,
    hinted:W_TASK_HINTED,
    adaptiveMode:W_ADAPTIVE_MODE,adaptiveActivity:W_ADAPTIVE_ACTIVITY,adaptiveReported:W_ADAPTIVE_REPORTED,
    ...(W_PLAN_BLOCK_KEY?{planBlockKey:W_PLAN_BLOCK_KEY}:{}),
  },{owner:W_SESSION_OWNER,catalog:wPracticeCatalog()});
  if(!snapshot)return false;
  const previous=S.vocabularyRunner;S.vocabularyRunner=snapshot;
  if(save({wordWorkflowWrite:true}))return true;
  S.vocabularyRunner=previous;return false;
}
function wPrepareCatalogChange(){
  if(!S?.vocabularyRunner)return true;
  if(W_VIEW==='practice')return wPersistSession();
  const previous=S.vocabularyRunner;
  if(previous.schemaVersion!==1||previous.phase==='summary')return true;
  const owner=currentOwnerBinding(),catalog=wPracticeCatalog();
  const restored=restoreVocabularySnapshot(previous,{owner,catalog});
  if(!restored)return false;
  const frozen=createVocabularySnapshot(restored,{owner,catalog});
  if(!frozen)return false;
  S.vocabularyRunner=frozen;
  if(save({wordWorkflowWrite:true}))return true;
  S.vocabularyRunner=previous;return false;
}
function wResumePractice(){var snapshot=wStoredSession();if(!snapshot)return false;
  snapshot=clarifyVocabularySnapshot(snapshot,snapshot.catalog||wPracticeCatalog());
  WQ=snapshot.queue;WI=snapshot.index;W_EVENTS=snapshot.events;W_REPEAT_COUNTS=snapshot.repeatCounts;
  WDONE=W_EVENTS.filter(event=>!event.introduced).length;WCORRECT=W_EVENTS.filter(event=>event.independentSuccess).length;
  W_SESSION_ATTEMPT_ID=snapshot.sessionId;W_SESSION_STARTED_AT=snapshot.startedAt;W_SESSION_OWNER=currentOwnerBinding();
  W_ADAPTIVE_MODE=snapshot.adaptiveMode;W_ADAPTIVE_ACTIVITY=snapshot.adaptiveActivity;W_ADAPTIVE_REPORTED=snapshot.adaptiveReported;
  W_PLAN_BLOCK_KEY=snapshot.planBlockKey||null;
  W_MODULE_ATTEMPT_REPORTED=snapshot.moduleAttemptReported;W_SUMMARY_SAVED=snapshot.summarySaved;
  W_TASK_COMMITTED=new Set();W_TASK_ADVANCED=new Set();W_TASK_REVIEWED=new Set();W_VIEW='practice';W_REPORT_GENERATION++;
  var area=wArea();if(!area)return false;
  area.innerHTML='<div id="w_card" class="vocab-practice-card"></div><div id="w_opts" class="vocab-practice-options"></div>';
  area.dataset.sessionAttemptId=W_SESSION_ATTEMPT_ID;wHeading('Тренировка');W_RESTORING=true;
  try{wRenderSession();W_TASK_HINTED=Boolean(snapshot.hinted);var token=W_TASK_TOKEN,task=WQ[WI],item=task&&wSessionItem(task);
    W_PENDING_ANSWER=snapshot.inputAnswer;W_PENDING_RESULT=snapshot.pendingResult;
    W_SELECTED_CHOICE=snapshot.selectedChoice;W_SELECTED_RATING=snapshot.selectedRating;
    if(snapshot.committed)W_TASK_COMMITTED.add(token);if(snapshot.reviewed)W_TASK_REVIEWED.add(token);
    if(snapshot.phase==='review')wShowFeedback(task,item,W_PENDING_RESULT,token);
    else if(snapshot.phase==='answer'&&task?.mode==='receptive_meaning')wMarkRecognitionResult(item,W_PENDING_RESULT,token);
    else if(snapshot.phase==='answer'&&task?.mode==='russian_reveal'){
      area.dataset.sessionPhase='answer';wSessionView().renderRussianReveal(document.getElementById('w_card'),document.getElementById('w_opts'),item,token);
      if(W_SELECTED_RATING)wChooseRussianRating(W_SELECTED_RATING,token);
    }else if(snapshot.phase==='task'){
      var input=document.getElementById('w_session_input');if(input)input.value=snapshot.inputAnswer;
      if(W_SELECTED_CHOICE)wChooseRecognition(wHandlerValue(W_SELECTED_CHOICE),token);
      if(W_TASK_HINTED)wMarkHelp(token);
    }
  }finally{W_RESTORING=false;}
  wPersistSession();return true;
}
function wResetToday(){if(S.wday!==todayStr()){S.wday=todayStr();S.wnewUsed=0}}
function wStoredProgress(word){
  return wordModule.progressRecord(S.srs,word);
}
function wProgressStorageKey(word){return wordModule.progressStorageKey(S.srs,word)}
function wStatusFor(word){
  var normalized=normalizeVocabularyWord(word),statuses=S.wstatus||{};
  if(statuses[word]||statuses[normalized])return statuses[word]||statuses[normalized];
  var key=Object.keys(statuses).find(function(value){return normalizeVocabularyWord(value)===normalized});
  return key?statuses[key]:null;
}
function wProgressFor(item){return migrateVocabularyProgress(wStoredProgress(item.w)||{word:item.w,stage:0,errorCount:0,reviewCount:0,dueAt:null})}
function wProvenance(item){
  if(['core','personal','generated','unknown'].includes(item.provenance))return item.provenance;
  if(Number(item.t)>=1)return'core';
  if(Number(item.t)===0)return wStatusFor(item.w)&&!String(item.ex||'').trim()?'personal':'generated';
  return wStatusFor(item.w)?'personal':'core';
}
function wStarted(item){return Boolean(wStoredProgress(item.w)||wStatusFor(item.w))}
function wOwnerCatalog(corrected=true){var catalog=EGE_WORDS.map(function(item){var change=corrected&&VOCABULARY_CORE_CORRECTIONS[normalizeVocabularyWord(item.w)];
    return change?Object.assign({},item,change):item});wordModule.mergeGenerated(catalog,wMergeAi());return catalog}
function wLibraryCatalog(){
  var items=wOwnerCatalog();
  (Array.isArray(S.personalWords)?S.personalWords:[]).forEach(function(card){items.push(wordModule.personalCardItem(card))});
  var seen=new Set(items.map(function(item){return normalizeVocabularyWord(item.w)}));
  var tombstones=new Set(Array.isArray(S.personalWordTombstones)?S.personalWordTombstones:[]);
  Object.entries(S.srs||{}).forEach(function(entry){
    var record=entry[1],displayWord=String((record&&record.word)||entry[0]||'').trim(),word=normalizeVocabularyWord(displayWord);
    if(word&&!seen.has(word)){items.push({w:displayWord,provenance:'unknown'});seen.add(word)}
  });
  Object.keys(S.wstatus||{}).forEach(function(key){
    var displayWord=String(key||'').trim(),word=normalizeVocabularyWord(displayWord);
    if(word&&!seen.has(word)&&!tombstones.has(personalVocabularyCardId(word))){items.push({id:personalVocabularyCardId(word),w:displayWord,provenance:'personal'});seen.add(word)}
  });
  return items.filter(function(item){var provenance=wProvenance(item),id=personalVocabularyCardId(item.w);
    if(provenance==='personal'&&tombstones.has(id))return false;
    return ['core','personal'].includes(provenance)||wStarted(item)});
}
function wPracticeCatalog(mode='auto'){if(mode==='auto'){const frozen=vocabularySnapshotCatalog(S?.vocabularyRunner,currentOwnerBinding());if(frozen)return frozen}
  if(mode==='auto'&&S?.vocabularyRunner?.phase!=='summary'&&S?.vocabularyRunner){
    var raw=wPracticeCatalog('raw');if(shouldUseLegacyVocabularyCatalog(S.vocabularyRunner,currentOwnerBinding(),raw))return raw}
  var byWord=new Map();
  var tombstones=new Set(Array.isArray(S.personalWordTombstones)?S.personalWordTombstones:[]);
  wOwnerCatalog(mode!=='raw').filter(function(item){var provenance=wProvenance(item);
    return (provenance==='core'||wStarted(item))
      &&!(provenance==='personal'&&tombstones.has(personalVocabularyCardId(item.w)))})
    .forEach(function(item){byWord.set(normalizeVocabularyWord(item.w),item)});
  (Array.isArray(S.personalWords)?S.personalWords:[]).forEach(function(card){
    var item=wordModule.personalCardItem(card);
    if(!tombstones.has(personalVocabularyCardId(item.w))){
      var key=normalizeVocabularyWord(item.w),base=byWord.get(key);
      byWord.set(key,base?Object.assign({},base,item,{p:item.p||base.p,ipa:item.ipa||base.ipa,level:item.level||base.level}):item);
    }});
  return Array.from(byWord.values()).map(function(item){
    var learningContext=reviewedVocabularyContent(item.w);
    return learningContext?Object.assign({},item,{learningContext:learningContext}):item;
  })}
function wLibraryEntries(){
  var catalog=wLibraryCatalog().map(function(item){return Object.assign({},item,{provenance:wProvenance(item)})});
  return wordModule.buildLibraryEntries(catalog,S.srs,{stateFor:function(record,item){
    if(!record&&wStatusFor(item.w))return'learning';
    return deriveVocabularyState(record?migrateVocabularyProgress(Object.assign({},record,{word:item.w})):wProgressFor(item))}});
}
function wPlan(){
  wResetToday();
  var catalog=wPracticeCatalog(),byWord=new Map();
  catalog.forEach(function(item){byWord.set(normalizeVocabularyWord(item.w),item)});
  var budget=wordModule.normalizeNewWordBudget(S.vocabularyNewBudget);
  var queue=buildVocabularyQueue(catalog.map(wProgressFor),{
    newWordBudget:budget,newAlreadyUsed:S.wnewUsed||0,newPerSession:5,reviewLimit:8,
  });
  function items(records){return records.map(function(record){return byWord.get(record.word)}).filter(Boolean)}
  var due=items(queue.due),weak=items(queue.weak),topic=String(S.vocabularyChosenTopic||'all');
  var available=catalog.filter(function(item){return deriveVocabularyState(wProgressFor(item))==='new'});
  var personal=available.filter(function(item){return wProvenance(item)==='personal'});
  var topicWords=available.filter(function(item){return wProvenance(item)!=='personal'
    &&(topic==='all'||String(item.t)===topic)});
  var fresh=personal.concat(topicWords).slice(0,queue.effectiveNewWordBudget);
  return {due:due,weak:weak,fresh:fresh,items:due.concat(weak,fresh),
    minutes:wordModule.estimateSessionMinutes({due:due.length,weak:weak.length,fresh:fresh.length})};
}
function wRenderFailure(){
  var area=wArea();if(!area)return;wSetPrimaryAction(null);
  ui.renderState(area,{kind:'error',title:'Словарь не открылся',
    description:'Попробуй ещё раз — сохранённые слова не потерялись.',
    actionLabel:'Повторить',onAction:initWords});wStateIllustration(area,'recovery');
}
function initWords(){if(!S)return;var area=wArea();wRenderNetworkState();
  if(hasActiveVocabularyPractice()&&area){
    wHeading('Тренировка');wProgress();return
  }
  W_ADAPTIVE_MODE=null;W_ADAPTIVE_ACTIVITY=null;W_ADAPTIVE_REPORTED=false;
  W_VIEW='loading';wSetPrimaryAction(null);if(area){ui.renderState(area,{kind:'loading',title:'Готовим словарь',description:'Считаем повторения и новые слова'});wStateIllustration(area,'thinking')}
  Promise.resolve().then(function(){wMigrate();wMergeAi();wResetToday();
    S.vocabularyNewBudget=wordModule.normalizeNewWordBudget(S.vocabularyNewBudget);
    wSync();if(W_VIEW==='loading'&&!(wNeedsPlanSummary(S.vocabularyRunner)&&wResumePractice()))wShowHome()}).catch(function(error){console.error('Vocabulary screen failed',error);wRenderFailure()})}
function launchVocabularyPractice(mode,topicId,{adaptiveBinding=null,authorityCurrent=null}={}){
  var modes={
    lexical_choice:{forcedMode:'receptive_meaning',activity:'vocabulary_lexical_choice'},
    english_production:{forcedMode:'english_production',activity:'vocabulary_productive'},
    contextual_production:{forcedMode:'contextual_production',activity:'vocabulary_context'},
    listening:{forcedMode:'listening',activity:'vocabulary_listening'},
  },config=modes[mode];
  if(!config||!Number.isInteger(topicId)||topicId<1||topicId>10||!S)return false;
  const activityId=config.activity+'_topic_'+topicId;
  const blockKey=adaptiveBinding?adaptiveBlockKey(adaptiveBinding):null;
  if(adaptiveBinding&&!blockKey)return false;
  var exerciseMode=config.forcedMode;
  wMigrate();wMergeAi();
  if(S.wday!==todayStr()){S.wday=todayStr();S.wnewUsed=0}
  var pool=wOwnerCatalog().filter(function(word){if(Number(word.t)!==topicId)return false;
    return Boolean(String(word.w||'').trim()&&String(word.tr||'').trim())});
  if(config.forcedMode==='contextual_production'){
    var reviewed=pool.filter(function(word){return Boolean(reviewedVocabularyContent(word.w))});
    if(reviewed.length)pool=reviewed;
    else{exerciseMode='english_production';toast('Для этой темы пока нет заданий с предложениями. Вспомним слова по переводу.');}
  }
  if(!pool.length)return false;
  var items=wordModule.buildDailyQueue(pool,S.srs,{newLimit:12}).slice(0,12);
  if(!items.length)items=pool.slice(0,12);
  if(blockKey)return wBeginSession(items,exerciseMode,{blockKey,activityId,mode:config.forcedMode,authorityCurrent});
  W_ADAPTIVE_MODE=config.forcedMode;
  W_ADAPTIVE_ACTIVITY=activityId;
  W_ADAPTIVE_REPORTED=false;wBeginSession(items,exerciseMode);wSync();
  return true;
}
function wBadge(x){var pos=W_POS[x.p]||x.pos||'СЛОВО';var top=W_TOPICS[x.t]||'';
  return '<div class="vocab-badge-row"><span class="vocab-badge vocab-badge--kind">'+ui.escapeHtml(pos)+'</span>'
  +(top?'<span class="vocab-badge">'+ui.escapeHtml(top)+'</span>':'')
  +'</div>'}
function wAnim(name,dur){ui.animate('w_card',name,dur)}
function wProgress(){var t=document.getElementById('w_today');if(t){var step=Math.min(WI+1,WQ.length);t.textContent=step+' / '+WQ.length;t.setAttribute('aria-label','Шаг '+step+' из '+WQ.length)}}
function wHeading(title){var heading=document.getElementById('w_header_title');if(heading)heading.textContent=title;
  var screen=document.getElementById('scr2');if(screen)screen.dataset.vocabularyView=W_VIEW;
  stopWordSpeech();
}
function wHandlerValue(value){return encodeURIComponent(value).replace(/'/g,'%27')}
function wSpeaker(label,value){
  return '<span class="vocab-speech-control"><button type="button" class="vocab-icon-btn vocab-speech" data-word-speech="'+wHandlerValue(normalizeVocabularyWord(value))+'" data-speech-label="'+ui.escapeHtml(label)+'" aria-label="'+ui.escapeHtml(label)+'" onclick="wSpeakLibraryValue(\''+wHandlerValue(value)+'\')">'
    +'<svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M11 5 6 9H3v6h3l5 4V5Z"/><path d="M15.5 8.5a5 5 0 0 1 0 7"/><path d="M18 6a8.5 8.5 0 0 1 0 12"/></svg><span class="vocab-speech-copy">Слушать</span></button><span class="vocab-speech-status" role="status" aria-live="polite"></span></span>';
}
function wUpdateSpeechState(state){
  document.querySelectorAll('#scr2 [data-word-speech]').forEach(function(button){
    var matches=decodeURIComponent(button.dataset.wordSpeech||'')===normalizeVocabularyWord(state.word);
    var status=matches?state.status:'idle';button.dataset.speechState=status;
    button.disabled=status==='loading';button.setAttribute('aria-busy',String(status==='loading'));
    var label=status==='loading'?'Загружаю звук':status==='playing'?'Остановить':status==='error'?'Повторить':'Слушать';
    var copy=button.querySelector('.vocab-speech-copy');if(copy)copy.textContent=label;
    button.setAttribute('aria-label',status==='idle'?button.dataset.speechLabel:label);
    var notice=button.parentElement?.querySelector('.vocab-speech-status');
    if(notice)notice.textContent=status==='error'?'Не удалось воспроизвести. Попробуй ещё раз.':'';
  });
}
function wSavedCard(item){return (Array.isArray(S?.personalWords)?S.personalWords:[]).some(function(card){return card.id===personalVocabularyCardId(item?.w)})}
function wSaveWordAction(item){if(!item)return'';var added=wSavedCard(item);
  if(!added&&!['core','generated'].includes(wProvenance(item)))return'';
  return '<button type="button" class="vocab-save-word" data-save-word="'+wHandlerValue(item.w)+'" '+(added?'disabled ':'')+'onclick="wSaveToMyWords(\''+wHandlerValue(item.w)+'\')">'+(added?'В моих словах':'В мои слова')+'</button>';
}
function wSaveToMyWords(encoded){var owner=currentOwnerBinding(),item=wFindWord(encoded),state=S;if(!owner||!state||!item)return;
  var readded=state.personalWordTombstones?.includes(personalVocabularyCardId(item.w))===true;
  var observedRevision=state.personalWordProjectionRevision;
  try{if(!wPrepareCatalogChange())throw new Error('SESSION_SAVE_FAILED');
    var [card]=savePracticeVocabularyCard([],Object.assign({},item,{provenance:wProvenance(item)}));
    if(S!==state||!wSameOwner(owner,currentOwnerBinding())||!save({readingWordEdit:{card,readded,observedRevision}}))throw new Error('SAVE_FAILED');
    document.querySelectorAll('#scr2 [data-save-word]').forEach(function(button){
      if(normalizeVocabularyWord(decodeURIComponent(button.dataset.saveWord||''))===normalizeVocabularyWord(item.w)){
        button.disabled=true;button.textContent='В моих словах';
      }
    });
    toast(navigator.onLine===false?'Добавлено на устройство. Синхронизируем при подключении.':'Добавлено в «Мои слова».');
    wPersistSession();
  }catch(error){
    toast(error instanceof RangeError?'В личном словаре уже 500 слов.':'Не удалось сохранить слово. Попробуй ещё раз.');}
}
function wShowMyWords(){W_LIBRARY_SCROLL=0;wStoreFilters({query:'',topics:[],states:[],provenances:['personal']});wShowLibrary()}
function wPracticeMyWords(){var items=(S.personalWords||[]).map(wordModule.personalCardItem);if(!items.length)return;
  wResetToday();var byWord=new Map(items.map(function(item){return[normalizeVocabularyWord(item.w),item]}));
  var queue=buildVocabularyQueue(items.map(wProgressFor),{newWordBudget:wordModule.normalizeNewWordBudget(S.vocabularyNewBudget),
    newAlreadyUsed:S.wnewUsed||0,newPerSession:5,reviewLimit:8});
  var selected=queue.items.map(function(progress){return byWord.get(progress.word)}).filter(Boolean);
  if(!selected.length){selected=items.filter(function(item){return Boolean(wStoredProgress(item.w))}).slice(0,8);
    if(!selected.length){toast('На сегодня новых слов достаточно. Завтра они появятся для повторения.');return;}}
  W_ADAPTIVE_MODE=null;W_ADAPTIVE_ACTIVITY=null;W_ADAPTIVE_REPORTED=false;wBeginSession(selected)}
function wHelpHtml(value,whole=false){
  var content=String(value||''),context=wHandlerValue(content),matches=Array.from(content.matchAll(/\b(?:take\s+care\s+of|be\s+keen\s+on|look\s+after|put\s+off|take\s+off|give\s+up|save\s+up)\b|[A-Za-z]+(?:['’-][A-Za-z]+)*/giu));
  if(!matches.length)return ui.escapeHtml(content);
  var choice=function(word){return '<button type="button" class="vocab-inline-help" data-w="'+wHandlerValue(word)+'" data-context="'+context+'" onclick="trWord(decodeURIComponent(this.dataset.w),this.dataset.context)" aria-label="Перевести '+ui.escapeHtml(word)+'">'+ui.escapeHtml(word)+'</button>'};
  if(whole)return choice(content);
  if(matches.length===1){var match=matches[0];return ui.escapeHtml(content.slice(0,match.index))+choice(match[0])+ui.escapeHtml(content.slice(match.index+match[0].length))}
  var unique=Array.from(new Set(matches.map(function(match){return match[0]})));
  return '<button type="button" class="vocab-tappable-text" data-context="'+context+'" onclick="wTapEnglishText(event,this)">'+ui.escapeHtml(content)+'</button>'
    +'<button type="button" class="vocab-text-help-toggle" aria-expanded="false" onclick="wToggleTextHelp(this)">Помощь с текстом</button>'
    +'<span class="vocab-text-help-choices" hidden>'+unique.map(choice).join('')+'</span>';
}
function wTapEnglishText(event,host){
  var selection=getSelection();if(!host||(selection?.toString()&&host.contains(selection.anchorNode)))return;
  var content=host.textContent||'',point=document.caretPositionFromPoint?.(event.clientX,event.clientY);
  var offset=point&&host.contains(point.offsetNode)?point.offset:null;
  if(offset==null){var range=document.caretRangeFromPoint?.(event.clientX,event.clientY);if(range&&host.contains(range.startContainer))offset=range.startOffset}
  if(offset==null)return;
  var words=Array.from(content.matchAll(/\b(?:take\s+care\s+of|be\s+keen\s+on|look\s+after|put\s+off|take\s+off|give\s+up|save\s+up)\b|[A-Za-z]+(?:['’-][A-Za-z]+)*/giu));
  var found=words.find(function(match){return offset>=match.index&&offset<=match.index+match[0].length})
    ||words.filter(function(match){return match.index<offset}).pop();
  if(found)trWord(found[0],host.dataset.context);
}
function wToggleTextHelp(button){var choices=button?.nextElementSibling;if(!choices)return;
  choices.hidden=!choices.hidden;button.setAttribute('aria-expanded',String(!choices.hidden));
  if(!choices.hidden)choices.querySelector('button')?.focus();
}
function wMarkHelp(token){if(!wTokenCurrent(token)||W_VIEW!=='practice'||wArea()?.dataset.sessionPhase!=='task')return;
  W_TASK_HINTED=true;var host=document.querySelector('#w_card .vocab-task');
  if(host&&!host.querySelector('.vocab-hint-notice'))host.insertAdjacentHTML('beforeend','<p class="vocab-hint-notice" role="status">С подсказкой. Позже вспомним это слово самостоятельно.</p>');
  wPersistSession()}
document.addEventListener('aisy:word-help',function(event){
  if(W_VIEW!=='practice'||wArea()?.dataset.sessionPhase!=='task')return;
  var owner=currentOwnerBinding(),detail=event.detail,task=WQ[WI],item=task&&wSessionItem(task);
  if(!wSameOwner(owner,W_SESSION_OWNER)||detail?.owner!==owner.username||detail?.generation!==owner.generation||!item)return;
  if(normalizeVocabularyWord(detail.word)===normalizeVocabularyWord(item.w))wMarkHelp(W_TASK_TOKEN);
});
function wSessionDecoration(){var task=WQ[WI],phase=wArea()?.dataset.sessionPhase;
  var scene=phase==='review'||phase==='answer'
    ?W_PENDING_RESULT?.outcome==='correct'&&W_PENDING_RESULT.independentSuccess?'success':'explain'
    :task?.bridge?'pause':task?.mode==='introduction'?'words':null;
  return scene&&typeof illustrationMarkup==='function'?illustrationMarkup(scene,{size:'small',className:'aisy-learning-feedback-art'}):''}
function wSessionView(){if(!W_SESSION_VIEW)W_SESSION_VIEW=createVocabularySessionView({
  escapeHtml:ui.escapeHtml,decoration:wSessionDecoration,badge:wBadge,speaker:wSpeaker,saveWordAction:wSaveWordAction,handlerValue:wHandlerValue,
  helpHtml:wHelpHtml,
  explainTask:function(item,token){return item.learningContext
    ?'<details class="vocab-sentence-help" ontoggle="if(this.open)wMarkHelp('+token+')"><summary onclick="wMarkHelp('+token+')">Подсказка</summary><p>'+ui.escapeHtml(item.learningContext.explanation)+'</p></details>':''},
  explainFeedback:function(task,item){return task.mode==='contextual_production'
    ?item.learningContext?.explanation||'':item.learningContext?.meaningExplanation||''},
  rewardsMarkup:wRewardsMarkup,
  setPrimaryAction:wSetPrimaryAction,
  requestFrame:function(callback){requestAnimationFrame(callback)},
});return W_SESSION_VIEW}
function wRewardsMarkup(){return '<section class="vocab-rewards" aria-labelledby="w_rewards_title">'
  +'<div><h2 id="w_rewards_title">Ася и твои достижения</h2><p>Баллы за занятия и самостоятельное повторение.</p></div>'
  +'<div class="vocab-rewards__score"><strong id="w_rewards_points">—</strong><span>баллов · уровень <span id="w_rewards_level">—</span></span></div>'
  +'<div class="vocab-rewards__progress"><progress id="w_rewards_progress" max="50" value="0" aria-label="Баллы до следующего уровня"></progress><small id="w_rewards_next">Проверяем прогресс…</small></div>'
  +'<p id="w_rewards_badges" class="vocab-rewards__badges" role="status">Проверяем награды…</p>'
  +'<button type="button" class="vocab-album-link" onclick="wShowAchievements()">Открыть альбом</button></section>'}
async function wRefreshRewards(){
  var owner=currentOwnerBinding(),sequence=++W_REWARDS_SEQUENCE;
  if(!owner||!document.getElementById('w_rewards_points'))return;
  try{var result=await apiGet('/api/v1/learning-rewards',{headers:{'X-EasyBoost-Expected-Owner':owner.username}});
    if(sequence!==W_REWARDS_SEQUENCE||!wSameOwner(owner,currentOwnerBinding())||apiResponseOwner(result)!==owner.username)return;
    var points=document.getElementById('w_rewards_points'),level=document.getElementById('w_rewards_level'),badges=document.getElementById('w_rewards_badges');
    if(!points||!level||!badges)return;
    var prior=points.textContent;points.textContent=String(result.points);level.textContent=String(result.level);
    var progress=document.getElementById('w_rewards_progress'),next=document.getElementById('w_rewards_next');
    if(progress)progress.value=Math.max(0,Math.min(50,result.points-(result.level-1)*50));
    if(next)next.textContent='До следующего уровня: '+Math.max(0,result.nextLevelAt-result.points);
    if(result.points>0&&prior!==String(result.points))points.classList.add('is-earned');
    var earned=(result.achievements||[]).filter(function(badge){return badge.earned});
    if(earned.length){badges.replaceChildren(...earned.map(function(badge){var chip=document.createElement('span');chip.className='vocab-rewards__badge';chip.textContent=badge.name;return chip}));}
    else badges.textContent='Первое достижение появится после занятия.';
  }catch(_){if(sequence!==W_REWARDS_SEQUENCE||!wSameOwner(owner,currentOwnerBinding()))return;
    var badges=document.getElementById('w_rewards_badges');if(badges)badges.textContent='Награды появятся после подключения и сохранения занятия.';}
}
function wClearAchievements(state){
  const offline=state==='offline';
  const points=document.getElementById('aisy_achievements_points');
  const level=document.getElementById('aisy_achievements_level');
  const progress=document.getElementById('aisy_achievements_progress');
  const modules=document.getElementById('aisy_achievements_modules');
  const list=document.getElementById('aisy_achievements_list');
  if(points)points.textContent=offline?'Баллы недоступны без сети':'Проверяем баллы…';
  if(level)level.textContent='';
  if(progress)progress.value=0;
  if(modules)modules.textContent=offline?'Подключись, чтобы проверить баллы.':'Проверяем занятия…';
  if(list)list.replaceChildren(Object.assign(document.createElement('li'),{
    textContent:offline?'Достижения проверим после подключения.':'Загружаем альбом…'}));
  renderGrammarMissionAlbum(document.getElementById('gm_album'),{state});
}
async function wRenderAchievements(){
  const owner=currentOwnerBinding();if(!owner)return;
  const sequence=++W_ALBUM_SEQUENCE;
  document.getElementById('aisy_achievements_back').textContent=W_ALBUM_RETURN==='scr11'?'← К профилю':'← К словам';
  setIllustration(document.getElementById('aisy_achievements_art'),'progress-folder',{size:'small'});
  document.getElementById('aisy_achievements_title')?.focus();
  const list=document.getElementById('aisy_achievements_list');
  wClearAchievements(navigator.onLine===false?'offline':'loading');
  if(navigator.onLine===false)return;
  const missionAlbum=document.getElementById('gm_album');
  try{
    const rewards=await apiGet('/api/v1/learning-rewards',{headers:{'X-EasyBoost-Expected-Owner':owner.username}});
    if(sequence!==W_ALBUM_SEQUENCE||!wSameOwner(owner,currentOwnerBinding())
      ||apiResponseOwner(rewards)!==owner.username||!document.getElementById('scr17')?.classList.contains('on'))return;
    renderGrammarMissionAlbum(missionAlbum,{state:'ready',rewards});
    document.getElementById('aisy_achievements_points').textContent=rewards.points+' баллов Aisy';
    document.getElementById('aisy_achievements_level').textContent='Уровень '+rewards.level+' · до следующего '+Math.max(0,rewards.nextLevelAt-rewards.points);
    document.getElementById('aisy_achievements_progress').value=Math.max(0,Math.min(50,rewards.points-(rewards.level-1)*50));
    const moduleNames={vocabulary:'Слова',grammar:'Грамматика',reading:'Чтение',listening:'Аудирование',writing:'Письмо',speaking:'Говорение'};
    const modulePoints=Object.entries(rewards.byModule||{}).filter(function(entry){return entry[1]>0})
      .map(function(entry){return moduleNames[entry[0]]+' · '+entry[1]});
    document.getElementById('aisy_achievements_modules').textContent=modulePoints.length
      ?modulePoints.join(' · '):'Баллы появятся после завершённого занятия.';
    const explanations={
      'first-step':'Заверши первое занятие.',
      'remembered-later':'Вспомни слово самостоятельно в другой день.',
      'own-rhythm':'Занимайся в три разных дня за неделю.',
      'words-in-context':'Примени пять разных слов в новых предложениях.',
      'first-letter':'Заверши первое письмо.',
      'first-voice':'Заверши первую тренировку говорения.',
      'three-skills':'Потренируй три разных навыка.',
    };
    list.replaceChildren(...(rewards.achievements||[]).map(function(badge){
      const item=document.createElement('li');item.className='aisy-achievements__badge'+(badge.earned?' is-earned':'');
      const name=document.createElement('strong');name.textContent=badge.name;
      const detail=document.createElement('span');detail.textContent=badge.earned?'Получено':explanations[badge.id]||'Появится после практики.';
      item.append(name,detail);return item;
    }));
  }catch(_){if(sequence!==W_ALBUM_SEQUENCE||!wSameOwner(owner,currentOwnerBinding()))return;
    wClearAchievements(navigator.onLine===false?'offline':'unavailable');
    if(list)list.innerHTML='<li>Не удалось загрузить альбом. Вернись к словам и открой снова.</li>';}
}
function wReturnFromAchievements(){
  if(backToPreviousLabel('scr17'))back();
  else{W_ALBUM_SEQUENCE++;show(W_ALBUM_RETURN)}
  document.querySelector('.screen.on h1')?.focus()}
function wSpeakLibraryValue(encoded){var text=decodeURIComponent(encoded||''),owner=currentOwnerBinding(),token=W_TASK_TOKEN,view=W_VIEW;
  var state=getWordSpeechState();
  if(state.status==='playing'&&normalizeVocabularyWord(state.word)===normalizeVocabularyWord(text)){stopWordSpeech();return}
  return wSpeak(text,{isCurrent:function(){return wSameOwner(owner,currentOwnerBinding())&&W_VIEW===view&&W_TASK_TOKEN===token&&document.getElementById('scr2')?.classList.contains('on')}});
}
function wShowHome(token){
  if(token!==undefined&&!wTokenCurrent(token))return;var area=wArea();if(!area)return;
  wPersistSession();if(S.vocabularyRunner?.phase==='summary'){
    if(!S.vocabularyRunner.moduleAttemptReported)void wReportSessionAttempt();
    void queueVocabularyCompletion();
  }
  var focusHome=['library','practice','topics'].includes(W_VIEW);W_VIEW='home';wHeading('Слова');
  var plan=wPlan(),budget=wordModule.normalizeNewWordBudget(S.vocabularyNewBudget),resume=wStoredSession();
  var total=plan.items.length,entries=wLibraryEntries(),topicCounts={};
  var previouslyMarked=entries.filter(function(entry){var saved=wStoredProgress(entry.word);
    return Number(saved?.stage??saved?.s)>=5&&entry.state!=='strong'}).length;
  var trend7=buildVocabularyTrend(S.vocabularyHistory,{days:7}),trend30=buildVocabularyTrend(S.vocabularyHistory,{days:30});
  entries.forEach(function(entry){entry.topicIds.forEach(function(id){if(W_TOPICS[id])topicCounts[id]=(topicCounts[id]||0)+1})});
  var topicOverview=Object.keys(topicCounts).sort(function(left,right){return topicCounts[right]-topicCounts[left]}).slice(0,3);
  area.innerHTML='<section class="vocab vocab-home" aria-labelledby="w_home_title">'
    +'<header class="aisy-learning-intro"><div class="aisy-learning-intro__copy"><h1 id="w_home_title" tabindex="-1">Сегодня</h1><p class="aisy-learning-lead">Небольшой план для твоего словаря.</p>'
    +'<div class="vocab-stats" aria-label="План на сегодня">'
    +'<article><strong>'+plan.due.length+'</strong><span>к сроку</span></article>'
    +'<article><strong>'+plan.fresh.length+'</strong><span>новых</span></article>'
    +'<article><strong>'+plan.minutes+'</strong><span>минут</span></article></div></div>'+illustrationMarkup('words',{size:'section',className:'aisy-learning-intro__art'})+'</header>'
    +(plan.weak.length?'<p class="vocab-note">Ещё '+plan.weak.length+' '+(plan.weak.length===1?'слово требует':'слова требуют')+' внимания — они уже учтены во времени.</p>':'')
    +(previouslyMarked?'<p class="vocab-note">Ранее отмеченные слова сохранены. Закрепление подтвердим после самостоятельных повторений.</p>':'')
    +'<div class="vocab-home-choices"><button type="button" class="vocab-library-link" onclick="wShowMyWords()"><span><strong>Мои слова</strong><small>Добавленные тобой карточки</small></span></button>'
    +'<button type="button" class="vocab-library-link" onclick="wShowTopics()">'
    +'<span><strong>Темы ЕГЭ</strong><small>'+(S.vocabularyChosenTopic&&S.vocabularyChosenTopic!=='all'?ui.escapeHtml(W_TOPICS[S.vocabularyChosenTopic]||'Выбранная тема'):'Выбери тему для новых слов')+'</small></span><span aria-hidden="true">›</span></button></div>'
    +wRewardsMarkup()
    +(!total?'<section class="vocab-empty-plan" role="status" aria-live="polite" aria-labelledby="w_empty_plan_title">'
      +'<strong id="w_empty_plan_title">На сегодня всё</strong><span>Следующие слова появятся здесь, когда подойдёт срок повторения.</span></section>':'')
    +'<fieldset class="vocab-budget"><legend>Новых слов за день</legend><div class="vocab-budget-options" role="group" aria-label="Количество новых слов">'
    +wordModule.newWordBudgets.map(function(value){var selected=value===budget;
      return '<button type="button" id="w_budget_'+value+'" class="vocab-budget-btn'+(selected?' is-selected':'')+'" aria-pressed="'+selected+'" onclick="wSetBudget('+value+')">'+value+'</button>'}).join('')
    +'</div><p id="w_budget_note" role="status" aria-live="polite">Если накопились повторения, новых слов будет меньше.</p></fieldset>'
    +(S.vocabularyHistory?.length?wSessionView().trendMarkup(trend7,trend30):'<p class="vocab-trend-empty">После первого занятия здесь появится история самостоятельных ответов.</p>')
    +'<button type="button" class="vocab-library-link" onclick="wOpenFullLibrary()">'
    +'<span><strong>Библиотека</strong><small>Словарь Aisy и все начатые слова</small></span><span aria-hidden="true">'+entries.length+' ›</span></button>'
    +(topicOverview.length?'<section class="vocab-topic-overview" aria-labelledby="w_topic_overview_title"><h2 id="w_topic_overview_title">Темы библиотеки</h2><div>'
      +topicOverview.map(function(id){return'<span>'+ui.escapeHtml(W_TOPICS[id])+' · '+topicCounts[id]+'</span>'}).join('')+'</div></section>':'')
    +'</section>';
  wSetPrimaryAction(resume?.phase==='summary'?'Открыть итог тренировки':resume?'Продолжить тренировку':total?'Начать · '+total:'На сегодня всё','wStartPractice()',!total&&!resume);
  void wRefreshRewards();
  if(focusHome)requestAnimationFrame(function(){var heading=document.getElementById('w_home_title');if(heading)heading.focus()})}
function wShowTopics(){var area=wArea();if(!area)return;wSetPrimaryAction(null);W_VIEW='topics';wHeading('Темы ЕГЭ');
  var selected=String(S.vocabularyChosenTopic||'all'),catalog=wOwnerCatalog();
  area.innerHTML='<section class="vocab vocab-topics" aria-labelledby="w_topics_title">'
    +'<button type="button" class="vocab-back" onclick="wShowHome()" aria-label="Вернуться к плану слов">←</button>'
    +'<h1 id="w_topics_title" tabindex="-1">Выбери тему</h1>'
    +'<p>Тема подскажет, какие новые слова взять. Слова, которые пора повторить, останутся в плане.</p>'
    +'<div class="vocab-topic-list">'
    +[['all','Все темы'],...Object.entries(W_TOPICS).filter(function(entry){return entry[0]!=='0'})].map(function(entry){
      var id=entry[0],count=id==='all'?catalog.length:catalog.filter(function(item){return String(item.t)===id}).length;
      return '<button type="button" class="vocab-topic-choice" aria-pressed="'+(selected===id)+'" onclick="wChooseTopic(\''+id+'\')">'
        +'<strong>'+ui.escapeHtml(entry[1])+'</strong><span>'+count+' слов</span></button>';
    }).join('')+'</div></section>';
  area.querySelector('#w_topics_title')?.focus();}
function wChooseTopic(id){if(id!=='all'&&!Object.hasOwn(W_TOPICS,String(id)))return;
  S.vocabularyChosenTopic=String(id);save({queueNow:true});wShowHome();}
function wSetBudget(value){
  S.vocabularyNewBudget=wordModule.normalizeNewWordBudget(value);save();wShowHome();
  var selected=document.getElementById('w_budget_'+S.vocabularyNewBudget);if(selected)selected.focus()}
function wStartPractice(){
  if(wResumePractice())return;
  W_ADAPTIVE_MODE=null;W_ADAPTIVE_ACTIVITY=null;W_ADAPTIVE_REPORTED=false;
  var plan=wPlan();wBeginSession(plan.items);
}
async function wBeginSession(items,forcedMode,plan=null){
  if(S.vocabularyRunner?.phase==='summary'){
    if(W_START_PENDING)return;const state=S,startOwner=currentOwnerBinding();W_START_PENDING=true;
    try{if(!S.vocabularyRunner.moduleAttemptReported)await wReportSessionAttempt();
      if(S!==state||!wSameOwner(startOwner,currentOwnerBinding()))return;
      if(wNeedsPlanSummary(S.vocabularyRunner)){wResumePractice();return false}
      if(await queueVocabularyCompletion()!==true){toast('Не удалось сохранить итог. Попробуй начать ещё раз.');return;}
      if(S!==state||!wSameOwner(startOwner,currentOwnerBinding()))return;
    }finally{W_START_PENDING=false;}
  }
  if(!plan)return wOpenSession(items,forcedMode);
  const owner=currentOwnerBinding();
  if(!owner)return false;
  const opened=await window.EasyBoostSync.withOwnerIncarnationLock({owner:owner.username,ownerGeneration:owner.generation},()=>{
    if(plan.authorityCurrent&&plan.authorityCurrent()!==true)return false;
    const latest=window.EasyBoostStore.loadLocal(owner.username,owner.generation,{restoreListeningReviewHistory:false}).vocabularyRunner;
    if(latest?.planBlockKey===plan.blockKey&&latest.adaptiveActivity===plan.activityId
      &&wSameOwner(latest.owner,owner)&&latest.phase!=='summary'){
      S.vocabularyRunner=latest;
      if(wResumePractice())return true;
    }
    if(latest?.phase==='summary'&&!latest.moduleAttemptReported)return false;
    return wOpenSession(items,forcedMode,plan);
  });
  return opened===true;
}
function wOpenSession(items,forcedMode,plan=null){
  if(!canQueueVocabularyAttempt()){toast('Очередь результатов заполнена. Подключись к сети и попробуй ещё раз.');return false}
  const previous=S.vocabularyRunner;
  S.vocabularyRunner=null;
  W_PLAN_BLOCK_KEY=plan?.blockKey||null;
  if(plan){W_ADAPTIVE_MODE=plan.mode;W_ADAPTIVE_ACTIVITY=plan.activityId;W_ADAPTIVE_REPORTED=false}
  var progressByWord={};items.forEach(function(item){var progress=wStoredProgress(item.w);if(progress)progressByWord[item.w]=progress});
  WQ=clarifyVocabularyQueue(composeVocabularySession(items,{progressByWord:progressByWord,forcedMode:forcedMode,
    contextAvailable:function(item){return Boolean(reviewedVocabularyContent(item.w))}}),wPracticeCatalog());WI=0;WDONE=0;WCORRECT=0;
  W_EVENTS=[];W_REPEAT_COUNTS={};W_PENDING_ANSWER='';W_PENDING_RESULT=null;W_SELECTED_CHOICE='';W_SELECTED_RATING='';W_TASK_HINTED=false;W_SUMMARY_SAVED=false;W_LAST_SUMMARY=null;W_VIEW='practice';
  W_TASK_TOKEN=0;W_TASK_COMMITTED=new Set();W_TASK_ADVANCED=new Set();W_TASK_REVIEWED=new Set();
  W_SESSION_ATTEMPT_ID=wAttemptId();W_SESSION_OWNER=currentOwnerBinding();W_SESSION_STARTED_AT=Date.now();W_MODULE_ATTEMPT_REPORTED=false;
  W_REPORT_GENERATION+=1;
  var area=wArea();if(!area)return;
  area.dataset.sessionAttemptId=W_SESSION_ATTEMPT_ID;area.dataset.sessionIndex='0';area.dataset.sessionPhase='task';
  area.innerHTML='<div id="w_card" class="vocab-practice-card"></div><div id="w_opts" class="vocab-practice-options"></div>';
  wHeading('Тренировка');wRender();
  if(plan&&S.vocabularyRunner?.sessionId!==W_SESSION_ATTEMPT_ID){
    S.vocabularyRunner=previous;W_PLAN_BLOCK_KEY=null;WQ=[];W_VIEW='home';
    wRenderFailure();return false;
  }
  if(plan)wSync();
  return true;
}
function wFilters(){
  var value=S.vocabularyLibraryFilters;
  if(!value||typeof value!=='object')value={};
  return {
    query:String(value.query||''),
    topics:Array.isArray(value.topics)?value.topics.map(String):[],
    states:Array.isArray(value.states)?value.states.map(String):[],
    provenances:Array.isArray(value.provenances)?value.provenances.map(String):[],
  };
}
function wStoreFilters(filters){S.vocabularyLibraryFilters=filters;save()}
function wFilterCheckbox(kind,value,label,selected){
  return '<label class="vocab-filter-chip"><input type="checkbox" aria-label="'+ui.escapeHtml(label)+'" value="'+ui.escapeHtml(value)+'" '+(selected?'checked ':'')
    +'onchange="wSetLibraryFilter(\''+kind+'\',this.value,this.checked)"><span>'+ui.escapeHtml(label)+'</span></label>';
}
function wAvailableTopics(entries){
  var ids=new Set();entries.forEach(function(entry){entry.topicIds.forEach(function(id){ids.add(id)})});
  return Array.from(ids).sort(function(left,right){return Number(left)-Number(right)})
}
function wOpenFullLibrary(){W_LIBRARY_SCROLL=0;
  wStoreFilters({query:'',topics:[],states:[],provenances:[]});wShowLibrary();}
function wShowLibrary(){
  wPersistSession();
  var area=wArea();if(!area)return;wSetPrimaryAction(null);var returnWord=W_VIEW==='detail'?W_DETAIL_RETURN_WORD:'';
  var announceLibrary=W_VIEW!=='library';W_VIEW='library';wHeading('Библиотека');
  var entries=wLibraryEntries(),filters=wFilters(),topics=wAvailableTopics(entries);
  area.innerHTML='<section class="vocab vocab-library" aria-labelledby="w_library_title">'
    +'<div class="vocab-view-head"><button type="button" class="vocab-back" onclick="wShowHome()" aria-label="Вернуться на главную словаря">←</button>'
    +'<div><h1 id="w_library_title" tabindex="-1">'+(filters.provenances.length===1&&filters.provenances[0]==='personal'?'Мои слова':'Библиотека')+'</h1></div>'+illustrationMarkup('words',{size:'small',className:'aisy-learning-library-art'})+'</div>'
    +'<nav class="vocab-library-tabs" aria-label="Списки слов"><button type="button" onclick="wClearLibraryFilters()" '+(!filters.provenances.length?'aria-current="page"':'')+'>Все слова</button><button type="button" onclick="wShowMyWords()" '+(filters.provenances.length===1&&filters.provenances[0]==='personal'?'aria-current="page"':'')+'>Мои слова</button></nav>'
    +(filters.provenances.includes('personal')&&S.personalWords?.length?'<button type="button" class="aisy-button aisy-button--secondary" onclick="wPracticeMyWords()">Тренировать мои слова</button>':'')
    +'<label id="w_library_search_label" class="vocab-search-label" for="w_library_search">Поиск по слову или переводу</label>'
    +'<input id="w_library_search" class="vocab-search" type="search" aria-labelledby="w_library_search_label" value="'+ui.escapeHtml(filters.query)+'" autocomplete="off" placeholder="Например, achievement" oninput="wSetLibrarySearch(this.value)">'
    +'<details class="vocab-filters"><summary>Фильтры</summary>'
    +'<fieldset><legend>Темы</legend><div class="vocab-filter-grid">'
    +topics.map(function(id){return wFilterCheckbox('topics',id,W_TOPICS[id]||('Тег '+id),filters.topics.includes(id))}).join('')+'</div></fieldset>'
    +'<fieldset><legend>Статусы</legend><div class="vocab-filter-grid">'
    +Object.keys(W_STATE_LABELS).map(function(id){return wFilterCheckbox('states',id,W_STATE_LABELS[id],filters.states.includes(id))}).join('')+'</div></fieldset>'
    +'<fieldset><legend>Источник</legend><div class="vocab-filter-grid">'
    +Object.keys(W_PROVENANCE_LABELS).map(function(id){return wFilterCheckbox('provenances',id,W_PROVENANCE_LABELS[id],filters.provenances.includes(id))}).join('')+'</div></fieldset>'
    +'<button type="button" class="vocab-clear" onclick="wClearLibraryFilters()">Сбросить фильтры</button></details>'
    +'<p id="w_library_status" class="vocab-results-status" role="status" aria-live="polite" aria-atomic="true"></p>'
    +'<div id="w_library_results"></div></section>';
  wRenderLibraryResults();requestAnimationFrame(function(){area.scrollTop=W_LIBRARY_SCROLL;
    if(returnWord){var buttons=Array.from(area.querySelectorAll('.vocab-word-open'));
      var target=buttons.find(function(button){return button.dataset.vocabWord===returnWord})||document.getElementById('w_library_title');
      if(target)target.focus()}
    else if(announceLibrary){var heading=document.getElementById('w_library_title');if(heading)heading.focus()}})}
function wSetLibrarySearch(value){var filters=wFilters();filters.query=String(value||'');wStoreFilters(filters);wRenderLibraryResults()}
function wSetLibraryFilter(kind,value,checked){
  if(!['topics','states','provenances'].includes(kind))return;
  var filters=wFilters(),selected=new Set(filters[kind]);if(checked)selected.add(String(value));else selected.delete(String(value));
  filters[kind]=Array.from(selected);wStoreFilters(filters);wRenderLibraryResults()}
function wClearLibraryFilters(){
  wStoreFilters({query:'',topics:[],states:[],provenances:[]});W_LIBRARY_SCROLL=0;wShowLibrary();
  var search=document.getElementById('w_library_search');if(search)search.focus()}
function wRenderLibraryResults(){
  stopWordSpeech();
  var host=document.getElementById('w_library_results'),status=document.getElementById('w_library_status');if(!host)return;
  try{
    var visible=wordModule.filterLibraryEntries(wLibraryEntries(),wFilters());
    if(status)status.textContent='Найдено слов: '+visible.length;
    if(!visible.length){var firstPersonal=!S.personalWords?.length&&wFilters().provenances.includes('personal')&&!wFilters().query;
      ui.renderState(host,{kind:'empty',title:firstPersonal?'Пока нет своих слов':'Ничего не нашлось',
        description:firstPersonal?'Открой библиотеку, выбери слово и нажми «Добавить в мои слова».':'Измени запрос или сбрось фильтры.',
        actionLabel:firstPersonal?'Открыть библиотеку':'Сбросить фильтры',onAction:wClearLibraryFilters});wStateIllustration(host,'empty','section');return}
    host.innerHTML='<ul class="vocab-word-list">'+visible.map(function(entry){
      var word=ui.escapeHtml(entry.word),translation=entry.translation?ui.escapeHtml(entry.translation):'Перевод пока не добавлен';
      var topics=entry.topicIds.map(function(id){return '<span>'+ui.escapeHtml(W_TOPICS[id]||('Тег '+id))+'</span>'}).join('');
      return '<li class="vocab-word-row vocab-source-'+entry.provenance+'">'
        +'<button type="button" class="vocab-word-open" data-vocab-word="'+wHandlerValue(entry.word)+'" data-vocab-id="'+wHandlerValue(entry.id)+'" onclick="wShowWord(\''+wHandlerValue(entry.id)+'\')">'
        +'<span class="vocab-word-main"><strong>'+word+'</strong><small>'+translation+'</small></span>'
        +'<span class="vocab-word-meta"><span class="vocab-state">'+W_STATE_LABELS[entry.state]+'</span>'
        +'<span class="vocab-provenance">'+W_PROVENANCE_LABELS[entry.provenance]+'</span></span>'
        +(topics?'<span class="vocab-topic-tags">'+topics+'</span>':'')+'</button>'
        +wSpeaker('Озвучить слово '+entry.word,entry.word)+'</li>'}).join('')+'</ul>';
  }catch(error){console.error('Vocabulary library failed',error);if(status)status.textContent='';
    ui.renderState(host,{kind:'error',title:'Слова не показались',description:'Повтори загрузку списка.',
      actionLabel:'Повторить',onAction:wRenderLibraryResults});wStateIllustration(host,'recovery','section')}}
function wFindWord(encoded){
  var value=decodeURIComponent(encoded||''),items=wLibraryCatalog();
  return items.find(function(item){var provenance=wProvenance(item),id=String(item.id||provenance+':'+normalizeVocabularyWord(item.w));return id===value})
    ||items.find(function(item){return normalizeVocabularyWord(item.w)===normalizeVocabularyWord(value)})||null}
function wMetadata(label,value,missing){
  return '<div><dt>'+label+'</dt><dd class="'+(value?'':'is-missing')+'">'+ui.escapeHtml(value||missing)+'</dd></div>'}
function wHonestDetailItem(item){
  var legacyPersonal=wProvenance(item)==='personal'&&Number(item.t)===0&&!item.provenance
    &&!String(item.ex||'').trim()&&!(Array.isArray(item.examples)&&item.examples.length);
  return legacyPersonal?Object.assign({},item,{p:null,pos:null}):item;
}
function wShowWord(encoded){
  var area=wArea();if(!area)return;wSetPrimaryAction(null);W_LIBRARY_SCROLL=area.scrollTop;var item=wFindWord(encoded);
  if(!item){ui.renderState(area,{kind:'error',title:'Карточка не найдена',description:'Вернись в библиотеку и выбери слово снова.',
    actionLabel:'В библиотеку',onAction:wShowLibrary});wStateIllustration(area,'recovery','section');return}
  var itemId=String(item.id||wProvenance(item)+':'+normalizeVocabularyWord(item.w));
  W_DETAIL_RETURN_WORD=wHandlerValue(item.w);W_VIEW='detail';wHeading('Карточка');
  var details=wordModule.wordDetails(wHonestDetailItem(item)),provenance=wProvenance(item);
  var curated=reviewedVocabularyContent(item.w),progress=wProgressFor(item),state=deriveVocabularyState(progress);
  var due=progress.dueAt==null?'':progress.dueAt<=Date.now()?' · пора повторить':' · повторить '+new Date(progress.dueAt).toLocaleDateString('ru-RU',{day:'numeric',month:'short'});
  var recent=Object.values(progress.dimensions).flatMap(function(dimension){return dimension.recent||[]})
    .sort(function(left,right){return right.at-left.at}).slice(0,8);
  var modeLabels={receptive_meaning:'Узнавание',russian_reveal:'Смысл',english_production:'Написание',contextual_production:'В предложении',listening:'На слух'};
  function attemptLabel(event){if(event.alternative)return'Другой верный вариант';if(event.outcome==='not_known')return'Не знал(а)';if(event.outcome==='almost')return'Почти, опечатка';
    if(event.outcome==='incorrect')return'Ошибка';if(event.mode==='russian_reveal')return'Отметил(а) как знакомое';
    return event.independent?'Самостоятельно':'С подсказкой'}
  var history=recent.length?'<section class="vocab-detail-section" aria-labelledby="w_detail_history_title"><h2 id="w_detail_history_title">История слова</h2><ul class="vocab-word-history">'
    +recent.map(function(event){return'<li><time datetime="'+new Date(event.at).toISOString()+'">'+new Date(event.at).toLocaleDateString('ru-RU',{day:'numeric',month:'short'})+'</time><span>'+ui.escapeHtml(modeLabels[event.mode]||'Практика')+'</span><strong>'+ui.escapeHtml(attemptLabel(event))+'</strong></li>'}).join('')+'</ul></section>':'';
  var meanings=details.meanings.length
    ?'<ul class="vocab-meanings">'+details.meanings.map(function(value){return'<li>'+ui.escapeHtml(value)+'</li>'}).join('')+'</ul>'
    :'<p class="vocab-missing">Перевод пока не добавлен</p>';
  var examples=details.examples.length?details.examples.map(function(example,index){
    var translation=example.translation||'Перевод примера пока не добавлен';
    return '<li class="vocab-example"><div><p lang="en">'+wHelpHtml(example.text)+'</p>'
      +wSpeaker('Озвучить пример '+(index+1),example.text)+'</div>'
      +'<button type="button" class="vocab-example-toggle" aria-expanded="false" aria-controls="w_example_translation_'+index+'" onclick="wToggleExampleTranslation('+index+',this)">Показать перевод</button>'
      +'<p id="w_example_translation_'+index+'" class="'+(example.translation?'':'is-missing')+'" hidden>'+ui.escapeHtml(translation)+'</p></li>'}).join('')
    :'<li class="vocab-missing">Примеры пока не добавлены</li>';
  area.innerHTML='<article class="vocab vocab-detail" aria-labelledby="w_detail_title">'
    +'<div class="vocab-view-head"><button id="w_detail_back" type="button" class="vocab-back" onclick="wShowLibrary()" aria-label="Вернуться в библиотеку">←</button>'
    +'<div><p class="vocab-kicker">'+W_PROVENANCE_LABELS[provenance]+'</p><h1 id="w_detail_title" tabindex="-1" lang="en">'+ui.escapeHtml(details.word)+'</h1></div>'
    +wSpeaker('Озвучить слово '+details.word,details.word)+'</div>'
    +'<p class="vocab-detail-status">'+W_STATE_LABELS[state]+ui.escapeHtml(due)+'</p>'
    +'<section class="vocab-detail-section"><h2>Значение</h2>'+meanings+'</section>'
    +(curated?'<p class="vocab-collocation">'+ui.escapeHtml(curated.collocation)+'</p>':'')
    +'<section class="vocab-detail-section"><h2>Примеры в контексте</h2><ul class="vocab-examples">'+examples+'</ul></section>'
    +history
    +'<details class="vocab-extra-meta"><summary>О слове подробнее</summary><dl class="vocab-metadata">'
    +wMetadata('Произношение',details.pronunciation,'Транскрипция пока не добавлена')
    +wMetadata('Часть речи',W_POS[details.partOfSpeech]||details.partOfSpeech,'Часть речи не указана')
    +wMetadata('Уровень',details.level,'Уровень пока не указан')
    +wMetadata('Источник карточки',details.source,'Источник пока не указан')+'</dl></details>'
    +'<button type="button" class="vocab-practice-word" onclick="wPracticeWord(\''+wHandlerValue(itemId)+'\')">Потренировать это слово</button>'
    +wSaveWordAction(item)+'<p class="vocab-readonly-note">Просмотр, озвучка и добавление в личный список не означают, что слово освоено.</p>'
    +(provenance==='personal'?'<section class="vocab-personal-actions" aria-labelledby="w_personal_actions_title">'
      +'<h2 id="w_personal_actions_title">Личная карточка</h2><p>Можно убрать слово из личного списка. Прогресс слова и общая карточка сохранятся.</p>'
      +'<button type="button" class="vocab-delete-personal" onclick="wDeletePersonalWord(\''+wHandlerValue(itemId)+'\',this)">Удалить личную карточку</button></section>':'')+'</article>';
  var detailHeading=document.getElementById('w_detail_title');if(detailHeading)detailHeading.focus()}
function wPracticeWord(encoded){var item=wFindWord(encoded);if(!item)return;
  W_ADAPTIVE_MODE=null;W_ADAPTIVE_ACTIVITY=null;W_ADAPTIVE_REPORTED=false;wBeginSession([item]);}
async function wDeletePersonalWord(encoded,button=null){
  const item=wFindWord(encoded),owner=currentOwnerBinding();
  if(!item||!owner||wProvenance(item)!=='personal'||button?.disabled)return;
  const id=String(item.id||personalVocabularyCardId(item.w));
  if(!id.startsWith('personal:'))return;
  const detail=document.getElementById('w_detail_title'),navigationCurrent=captureNavigation();
  const current=()=>navigationCurrent()&&(!detail||detail.isConnected)&&wSameOwner(owner,currentOwnerBinding());
  if(!window.confirm('Удалить только личную карточку из чтения? Прогресс слова и общий словарь останутся.'))return;
  if(!wPrepareCatalogChange()){toast('Не удалось сохранить занятие. Попробуй ещё раз.');return}
  if(button)button.disabled=true;
  try{
    const saved=await deletePersonalReadingWord({removedId:id,word:normalizeVocabularyWord(item.w),removedAt:Date.now()},current);
    if(saved===null||!current())return;
    if(!saved){toast('Не удалось удалить карточку. Попробуй ещё раз.');return}
    wSync();wShowLibrary();
    try{toast('Личная карточка удалена. Прогресс слова сохранён.')}catch(e){}
  }finally{
    if(button?.isConnected)button.disabled=false;
  }
}
function wToggleExampleTranslation(index,button){
  var translation=document.getElementById('w_example_translation_'+index);if(!translation||!button)return;
  var expanded=button.getAttribute('aria-expanded')==='true';translation.hidden=expanded;
  button.setAttribute('aria-expanded',String(!expanded));button.textContent=expanded?'Показать перевод':'Скрыть перевод'}
function wSessionItem(task){var item=wPracticeCatalog().find(function(item){return normalizeVocabularyWord(item.w)===task.word});if(!item)return null;
  // Enrich old authored cards with labels only. Never replace the frozen question,
  // accepted answers or context identity behind an in-progress attempt.
  var authored=reviewedVocabularyContent(item.w),context=item.learningContext;
  if(authored&&context&&authored.id===context.id&&authored.prompt===context.prompt&&authored.answer===context.answer){
    return Object.assign({},item,{learningContext:Object.assign({},context,{cue:authored.cue,translation:authored.translation})});
  }
  return item;}
function wAcceptedEnglish(item){return Array.from(new Set([wBase(item.w)].concat(Array.isArray(item.acceptedAnswers)?item.acceptedAnswers:[]).filter(Boolean)))}
function wContextSurface(item){
  var base=wBase(item.w),escaped=base.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
  var match=String(item.ex||'').match(new RegExp('\\b'+escaped+'(?:es|s|ed|d|ing)?\\b','iu'));
  return match?match[0]:null;
}
function wContextBlank(item){if(item.learningContext)return item.learningContext.prompt;
  var surface=wContextSurface(item);
  return surface?String(item.ex).replace(surface,'_____'):'';
}
function wBridgeCandidates(failedWord){var seen=new Set([normalizeVocabularyWord(failedWord)]),candidates=[];
  function add(word){var normalized=normalizeVocabularyWord(word);if(!normalized||seen.has(normalized))return;
    seen.add(normalized);candidates.push({id:normalized+':bridge',word:normalized,mode:'bridge',introduced:false,reviewed:false})}
  WQ.slice(0,WI).forEach(function(task){if(task.mode!=='introduction')add(task.word)});
  wPracticeCatalog().forEach(function(item){add(item.w)});return candidates}
function wShowFeedback(task,item,result,token){var card=document.getElementById('w_card'),opts=document.getElementById('w_opts');
  if(!card||!opts||!wTokenCurrent(token))return;
  var area=wArea();if(area)area.dataset.sessionPhase='review';
  wSessionView().renderFeedback(card,opts,task,item,result,token);
  if(area)area.scrollTop=0;wUpdateSpeechState(getWordSpeechState());wPersistSession();}
function wMarkRecognitionResult(item,result,token){if(!wTokenCurrent(token))return;
  var correctOutcome=result.outcome==='correct';
  document.querySelectorAll('#w_opts [data-vocab-choice]').forEach(function(input){
    var value=decodeURIComponent(input.dataset.vocabChoice||''),selected=value===W_SELECTED_CHOICE,correct=value.trim().toLocaleLowerCase('ru')===String(item.tr).trim().toLocaleLowerCase('ru');
    input.checked=selected;
    var choice=input.closest('.vocab-choice'),label=choice?.querySelector('span')?.textContent||value;
    input.disabled=true;input.setAttribute('aria-disabled','true');input.classList.remove('is-selected');choice?.classList.remove('is-selected');
    if(correct){input.classList.add('is-correct');choice?.classList.add('is-correct');input.setAttribute('aria-label',label+' — верно')}
    else if(selected&&!correctOutcome){input.classList.add('is-incorrect');choice?.classList.add('is-incorrect');input.setAttribute('aria-label',label+' — ошибка')}
  });
  var status=document.getElementById('w_choice_status');if(status)status.textContent=correctOutcome
    ?'Верно. Выбран ответ: '+W_SELECTED_CHOICE+'.'
    :(W_SELECTED_CHOICE?'Ошибка. Выбран ответ: '+W_SELECTED_CHOICE+'. ':'Ответ не выбран. ')+'Верный ответ: '+item.tr+'.';
  var notKnown=document.querySelector('#w_opts .vocab-not-known');if(notKnown)notKnown.hidden=true;
  var area=wArea();if(area){area.dataset.sessionPhase='answer';area.scrollTop=0;}
  wSetPrimaryAction('Разобрать ответ','wShowRecognitionFeedback('+token+')',false);wFocusPrimaryAction()}
function wShowRecognitionFeedback(token){var task=WQ[WI],item=task&&wSessionItem(task);
  if(!task||!item||task.mode!=='receptive_meaning'||!W_PENDING_RESULT||!wClaimReview(token))return;
  wShowFeedback(task,item,W_PENDING_RESULT,token)}
function wRecordSessionOutcome(task,item,result,token){
  if(!wClaimCommit(token))return false;
  if(!srsRecordVocabularyOutcome(wProgressStorageKey(item.w),{
    mode:task.mode,outcome:result.outcome,now:Date.now(),sessionId:W_SESSION_ATTEMPT_ID,
    contextId:task.mode==='contextual_production'?item.learningContext?.id:null,
    assisted:result.outcome==='correct'&&!result.independentSuccess,
    alternative:result.alternative===true,
  })){
    W_TASK_COMMITTED.delete(Number(token));toast('Не удалось сохранить ответ. Освободи место на устройстве или попробуй снова.');return false;
  }
  W_EVENTS.push({word:task.word,mode:task.mode,outcome:result.outcome,
    ...(W_TASK_HINTED?{assisted:true}:{}),
    independentSuccess:result.independentSuccess,introduced:false,reviewed:task.reviewed});
  WDONE++;if(result.independentSuccess)WCORRECT++;
  if(['almost','incorrect','not_known'].includes(result.outcome)){
    var repeated=reinsertVocabularyFailure(WQ,task,{afterIndex:WI,minInterveningItems:2,
      repeatCounts:W_REPEAT_COUNTS,maxRepeatsPerWord:2,
      fallbackItems:wBridgeCandidates(task.word)});
    WQ=repeated.items;W_REPEAT_COUNTS=repeated.repeatCounts;
  }
  wSync();save({queueNow:true});
  W_PENDING_RESULT=result;
  if(task.mode==='receptive_meaning')wMarkRecognitionResult(item,result,token);
  else wShowFeedback(task,item,result,token);wPersistSession();return true}
function wCompleteIntroduction(token){var task=WQ[WI],item=task&&wSessionItem(task);if(!task||!item||task.mode!=='introduction'||!wClaimAdvance(token))return;
  W_EVENTS.push({word:task.word,mode:'introduction',introduced:true,reviewed:false});
  S.wnewUsed=(S.wnewUsed||0)+1;save({queueNow:true});WI++;W_PENDING_ANSWER='';wRender()}
function wCompleteBridge(token){var task=WQ[WI];if(!task||!task.bridge||!wClaimAdvance(token))return;WI++;W_PENDING_ANSWER='';wRender()}
function wChooseRecognition(encoded,token){var task=WQ[WI],item=task&&wSessionItem(task);if(!task||!item||task.mode!=='receptive_meaning'||!wTokenCurrent(token)||W_TASK_COMMITTED.has(Number(token)))return;
  W_SELECTED_CHOICE=decodeURIComponent(encoded||'');
  document.querySelectorAll('#w_opts [data-vocab-choice]').forEach(function(input){var selected=decodeURIComponent(input.dataset.vocabChoice||'')===W_SELECTED_CHOICE;
    input.checked=selected;input.classList.toggle('is-selected',selected);input.closest('.vocab-choice')?.classList.toggle('is-selected',selected)});
  wSetPrimaryAction('Проверить ответ','wSubmitRecognition('+token+')',false);wPersistSession()}
function wSubmitRecognition(token){var task=WQ[WI],item=task&&wSessionItem(task);
  if(!task||!item||task.mode!=='receptive_meaning'||!W_SELECTED_CHOICE)return;
  var result=gradeVocabularyAnswer({mode:task.mode,answer:W_SELECTED_CHOICE,acceptedAnswers:[item.tr]});
  wRecordSessionOutcome(task,item,result,token)}
function wRevealRussian(token){var task=WQ[WI],item=task&&wSessionItem(task),input=document.getElementById('w_session_input');
  if(!task||!item||task.mode!=='russian_reveal'||!input||!wClaimReview(token))return;W_PENDING_ANSWER=input.value||'';
  var card=document.getElementById('w_card'),opts=document.getElementById('w_opts');
  var area=wArea();if(area)area.dataset.sessionPhase='answer';
  wSessionView().renderRussianReveal(card,opts,item,token);wPersistSession()}
function wChooseRussianRating(rating,token){var task=WQ[WI];if(!task||task.mode!=='russian_reveal'||!wTokenCurrent(token)||W_TASK_COMMITTED.has(Number(token)))return;
  if(!['knew','almost','not_known'].includes(rating))return;W_SELECTED_RATING=rating;
  document.querySelectorAll('#w_opts [data-vocab-rating]').forEach(function(input){var selected=input.dataset.vocabRating===rating;
    input.checked=selected;input.classList.toggle('is-selected',selected);input.closest('.vocab-choice')?.classList.toggle('is-selected',selected)});
  wSetPrimaryAction('Сохранить оценку','wSubmitRussianRating('+token+')',false);wPersistSession()}
function wSubmitRussianRating(token){var task=WQ[WI],item=task&&wSessionItem(task);if(!task||!item||task.mode!=='russian_reveal'||!W_SELECTED_RATING)return;
  var result=gradeVocabularyAnswer({mode:task.mode,answer:W_PENDING_ANSWER,acceptedAnswers:[item.tr],selfRating:W_SELECTED_RATING});
  wRecordSessionOutcome(task,item,result,token)}
function wSubmitSession(token){var task=WQ[WI],item=task&&wSessionItem(task),input=document.getElementById('w_session_input');
  if(!task||!item||!input||input.dataset.done||!wTokenCurrent(token))return;
  if(task.mode==='russian_reveal'){wRevealRussian(token);return}
  if(task.mode==='contextual_production'&&!/^[A-Za-z]+(?:['’-][A-Za-z]+)*$/u.test(input.value.trim())){
    toast(input.value.trim()?'Впиши только одно английское слово на место пропуска.':'Впиши слово или нажми «Не знаю».');return;
  }
  input.dataset.done='true';var curated=item.learningContext;
  var accepted=task.mode==='contextual_production'&&curated?curated.accepted:
    task.mode==='contextual_production'&&wContextSurface(item)?[wContextSurface(item)]:
    task.mode==='english_production'&&curated?curated.productionAccepted:wAcceptedEnglish(item);
  var result=gradeVocabularyAnswer({mode:task.mode,answer:input.value,acceptedAnswers:accepted});
  if(result.outcome==='correct'){
    var target=task.mode==='contextual_production'&&curated?curated.answer:
      task.mode==='contextual_production'&&wContextSurface(item)?wContextSurface(item):wBase(item.w);
    if(normalizeVocabularyWord(result.normalizedAnswer)!==normalizeVocabularyWord(target)){
      result.independentSuccess=false;result.alternative=true;
    }
    if(task.mode==='contextual_production'&&!curated)result.independentSuccess=false;
    if(W_TASK_HINTED)result.independentSuccess=false;
  }
  if(!wRecordSessionOutcome(task,item,result,token))input.dataset.done='';}
function wNotKnown(token){var task=WQ[WI],item=task&&wSessionItem(task);if(!task||!item||task.mode==='introduction'||!wTokenCurrent(token))return;
  var input=document.getElementById('w_session_input'),answer=input?input.value:'';
  var result=gradeVocabularyAnswer({mode:task.mode,answer:answer,acceptedAnswers:task.mode==='receptive_meaning'?[item.tr]:wAcceptedEnglish(item),
    selfRating:task.mode==='russian_reveal'?'not_known':null,notKnown:true});
  wRecordSessionOutcome(task,item,result,token)}
function wSessionNext(token){if(!wClaimAdvance(token))return;WI++;W_PENDING_ANSWER='';W_PENDING_RESULT=null;W_SELECTED_CHOICE='';W_SELECTED_RATING='';wRender()}
function wOfferObsoletePlanResult(runner,owner){
  var area=wArea();
  if(W_VIEW!=='practice'||area?.dataset.sessionPhase!=='summary'||area.dataset.sessionAttemptId!==runner.sessionId
    ||area.querySelector('[data-vocabulary-obsolete-plan]'))return;
  area.querySelector('[data-vocabulary-plan-retry]')?.remove();
  var panel=document.createElement('div');panel.dataset.vocabularyObsoletePlan='';panel.setAttribute('role','status');
  var message=document.createElement('p');message.textContent='Учебный блок уже недоступен. Этот итог не изменит личный маршрут.';
  var button=document.createElement('button');button.type='button';button.className='aisy-button aisy-button--secondary';
  button.textContent='Закрыть итог и вернуться к словам';
  button.addEventListener('click',function(){
    var current=S?.vocabularyRunner;
    if(!wSameOwner(owner,currentOwnerBinding())||current?.sessionId!==runner.sessionId||current.phase!=='summary'
      ||current.moduleAttemptReported)return;
    S.vocabularyRunner=null;
    if(!save({wordWorkflowWrite:true})){S.vocabularyRunner=current;toast('Устройство не сохранило состояние. Попробуй ещё раз.');return}
    W_SESSION_ATTEMPT_ID='';wShowHome()
  });
  panel.append(message,button);area.append(panel)
}
function wReportSessionAttempt(){
  const runner=S?.vocabularyRunner,owner=currentOwnerBinding();
  if(!runner||runner.phase!=='summary'||!runner.summarySaved||!wSameOwner(runner.owner,owner))return Promise.resolve(false);
  if(runner.moduleAttemptReported===true)return Promise.resolve(true);
  if(W_REPORT_PENDING)return W_REPORT_PENDING;
  if(!SRV||!TOKEN)return Promise.resolve(false);
  const attempt=buildVocabularyModuleAttempt(runner.events,{id:runner.sessionId,
    durationMs:Date.now()-runner.startedAt,activity:runner.adaptiveActivity||'vocabulary_active_recall_session'});
  const sessionId=runner.sessionId;
  function current(){return wSameOwner(owner,currentOwnerBinding())&&S?.vocabularyRunner?.sessionId===sessionId}
  function markQueued(){
    if(!current())return false;
    S.vocabularyRunner.moduleAttemptReported=true;
    if(W_SESSION_ATTEMPT_ID===sessionId)W_MODULE_ATTEMPT_REPORTED=true;
    save({wordWorkflowWrite:true});return true;
  }
  let pending;
  if(runner.adaptiveActivity){
    pending=Promise.resolve(completeAdaptiveModuleActivity({module:'vocabulary',activityId:runner.adaptiveActivity,
      score:attempt.score,maxScore:attempt.maxScore,durationMs:attempt.durationMs,
      attemptId:attempt.id,metadata:attempt.metadata,planBlockKey:runner.planBlockKey}))
      .then(function(result){
        if(result?.terminal){if(current())wOfferObsoletePlanResult(runner,owner);return false}
        if(!result||(runner.planBlockKey&&result.queued)||!markQueued())return false;
        W_ADAPTIVE_REPORTED=true;if(!result.queued){
          wArea()?.querySelector('[data-vocabulary-plan-retry]')?.remove();
          void wRefreshRewards();
        }return true});
  }else{
    pending=Promise.resolve(syncModuleAttempt(attempt,{owner:owner.username,ownerGeneration:owner.generation}))
      .then(function(result){
        const stored=result?.status==='delivered'||result?.status==='queued_retry'
          &&result.code!=='GRAMMAR_MASTERY_QUEUE_LOCK_UNAVAILABLE';
        if(!stored){if(current()&&result?.status==='queue_full')
          toast('Очередь результатов заполнена. Подключись к сети и повтори сохранение.');return false}
        if(!markQueued())return false;
        if(result?.status==='delivered')void wRefreshRewards();return true;
      });
  }
  const task=pending.catch(function(){return false}).finally(function(){if(W_REPORT_PENDING===task)W_REPORT_PENDING=null});
  W_REPORT_PENDING=task;return task;
}
function wAcceptAdaptiveCompletion(detail){
  const runner=S?.vocabularyRunner,owner=currentOwnerBinding();
  if(!runner?.moduleAttemptReported||!runner.adaptiveReported||!wSameOwner(runner.owner,owner)
    ||detail?.owner!==owner.username||detail.ownerGeneration!==owner.generation
    ||detail.attemptId!==runner.sessionId||detail.activityId!==runner.adaptiveActivity)return;
  if(W_SESSION_ATTEMPT_ID===runner.sessionId){W_MODULE_ATTEMPT_REPORTED=true;W_ADAPTIVE_REPORTED=true}
  wArea()?.querySelector('[data-vocabulary-plan-retry]')?.remove();
}
function wShowPlanResultRetry(area){
  if(!area||!wNeedsPlanSummary(S?.vocabularyRunner)
    ||area.querySelector('[data-vocabulary-plan-retry], [data-vocabulary-obsolete-plan]'))return;
  var panel=document.createElement('div');panel.dataset.vocabularyPlanRetry='';panel.setAttribute('role','status');
  var message=document.createElement('p');message.textContent='Итог сохранён на устройстве. После подключения проверь отправку.';
  var button=document.createElement('button');button.type='button';button.className='aisy-button aisy-button--secondary';
  button.textContent='Повторить отправку';
  button.addEventListener('click',async function(){
    button.disabled=true;
    try{await wReportSessionAttempt()}finally{button.disabled=false}
  });
  panel.append(message,button);area.append(panel)
}
function wRenderSummary(card,opts,token){var summary=summarizeVocabularySession(W_EVENTS);W_LAST_SUMMARY=summary;
  var area=wArea();if(area)area.dataset.sessionPhase='summary';
  if(!W_SUMMARY_SAVED){W_SUMMARY_SAVED=true;S.vocabularyHistory=appendVocabularySessionHistory(S.vocabularyHistory,summary);wPersistSession();save({queueNow:true});wSync()}
  wSessionView().renderSummary(card,opts,summary,token);wStateIllustration(card,'progress-folder','section');
  wShowPlanResultRetry(area);wReportSessionAttempt();void wRefreshRewards()}
function wPracticeDifficult(){if(!W_LAST_SUMMARY)return;W_ADAPTIVE_MODE=null;W_ADAPTIVE_ACTIVITY=null;W_ADAPTIVE_REPORTED=false;
  var difficult=new Set(W_LAST_SUMMARY.difficultWords.map(function(item){return item.word}));
  var items=wPracticeCatalog().filter(function(item){return difficult.has(normalizeVocabularyWord(item.w))});if(items.length)wBeginSession(items)}
function wRenderSession(){var card=document.getElementById('w_card'),opts=document.getElementById('w_opts');if(!card||!opts)return;
  stopWordSpeech();var scrollArea=wArea();if(scrollArea)scrollArea.scrollTop=0;
  W_TASK_TOKEN+=1;W_SELECTED_CHOICE='';W_SELECTED_RATING='';W_PENDING_RESULT=null;W_TASK_HINTED=false;wProgress();var token=W_TASK_TOKEN,task=WQ[WI];
  var area=wArea();if(area){area.dataset.sessionToken=String(token);area.dataset.sessionIndex=String(WI);area.dataset.sessionPhase=task?'task':'summary'}
  if(!task){wRenderSummary(card,opts,token);wPersistSession();return}var item=wSessionItem(task);if(!item){WI++;wRender();return}
  wAnim('vocab-paper-settle','.36s');wSessionView().renderTask(card,opts,{task:task,item:item,
    choices:task.mode==='receptive_meaning'?buildVocabularyRecognitionOptions(wPracticeCatalog(),item,{seed:W_SESSION_ATTEMPT_ID+':'+WI+':'+task.word}):[],
    contextPrompt:task.mode==='contextual_production'?wContextBlank(item):'',token:token});
  wUpdateSpeechState(getWordSpeechState());wPersistSession();}
function wRender(){wRenderSession()}
/* Старая ссылка из профиля теперь открывает ту же постоянную библиотеку, уже с фильтром Strong. */
function wShowKnown(){W_LIBRARY_SCROLL=0;wStoreFilters({query:'',topics:[],states:['strong'],provenances:[]});wShowLibrary()}
function wExtra(){wMergeAi();
  var fresh=wOwnerCatalog().filter(function(x){var r=wStoredProgress(x.w);return !r||!r.s});
  wBeginSession(fresh.slice(0,5));
  if(fresh.length<40)wTopUp()}
/* фоновая генерация: база сама пополняется, сверяясь с уже известными словами */
var W_GEN=false,W_TOPUP_GENERATION=0,W_SCREEN_GENERATION=0;
async function wTopUp(){
  if(W_GEN)return;if(typeof SRV==='undefined'||!SRV||!TOKEN)return;
  var owner=currentOwnerBinding();if(!owner)return;
  var fresh=wOwnerCatalog().filter(function(x){var r=wStoredProgress(x.w);return !r||!r.s}).length;
  if(fresh>=40)return;W_GEN=true;var requestGeneration=++W_TOPUP_GENERATION;
  try{
    var have=wOwnerCatalog().map(function(x){return x.w}).slice(0,500);
    var d=await generateAiContent('vocabulary_cards',{count:8,exclude:have});
    if(requestGeneration!==W_TOPUP_GENERATION||!wSameOwner(owner,currentOwnerBinding()))return;
    if(Array.isArray(d)&&d.length){var have2={};wOwnerCatalog().forEach(function(x){have2[x.w]=1});
      var added=[];
      d.forEach(function(x){if(x.w&&x.tr&&!have2[x.w]&&(x.ex||'').toLowerCase().indexOf(x.w.replace(/^to /,'').toLowerCase())>=0){var it={w:x.w,p:x.p||'n',t:0,tr:x.tr,ex:x.ex||'',voice_tutor:x.voice_tutor||null,provenance:'generated'};added.push(it);have2[x.w]=1}});
      if(added.length){S.aiWords=(S.aiWords||[]).concat(added);save();wSync()}}
  }catch(e){}
  finally{if(requestGeneration===W_TOPUP_GENERATION)W_GEN=false}}
/* ИИ-набор слов теперь пополняет базу ЕГЭ */
async function genWords(){
  var owner=currentOwnerBinding();if(!owner)throw new Error('Vocabulary owner is unavailable');
  var requestGeneration=++W_SCREEN_GENERATION;
  const d=await generateAiContent('vocabulary_cards',{count:8,exclude:wOwnerCatalog().map(function(x){return x.w}).slice(0,500)});
  if(requestGeneration!==W_SCREEN_GENERATION||!wSameOwner(owner,currentOwnerBinding()))return false;
  if(!Array.isArray(d)||!d.length)throw 0;
  var have={};wOwnerCatalog().forEach(function(x){have[x.w]=1});var added=[];
  d.forEach(function(x){if(x.w&&x.tr&&!have[x.w]){added.push({w:x.w,p:x.p||'n',t:0,tr:x.tr,ex:x.ex||'',voice_tutor:x.voice_tutor||null,provenance:'generated'});have[x.w]=1}});
  if(added.length){S.aiWords=(S.aiWords||[]).concat(added);save()}
  initWords();return true}

subscribeWordSpeech(wUpdateSpeechState);
registerRouteHook(function(id,previous){
  if(id==='scr2'&&previous!=='scr17')initWords();else stopWordSpeech();
  if(id==='scr17'){
    if(previous!=='scr17')W_ALBUM_RETURN=previous;
    void wRenderAchievements();
  }else if(previous==='scr17')W_ALBUM_SEQUENCE++});
window.addEventListener('online',wRenderNetworkState);
window.addEventListener('offline',function(){wRenderNetworkState();if(document.getElementById('scr17')?.classList.contains('on')){
  W_ALBUM_SEQUENCE++;wClearAchievements('offline')}});
window.addEventListener('online',wRenderNetworkState);
window.addEventListener('offline',wRenderNetworkState);
window.addEventListener('adaptive-vocabulary-completed',event=>wAcceptAdaptiveCompletion(event.detail));
registerScreenGenerator('scr2',genWords);
registerAuthorityReset(function(authority){
  stopWordSpeech();
  W_REPORT_PENDING=null;
  W_REWARDS_SEQUENCE++;
  W_ALBUM_SEQUENCE++;
  wClearAchievements('owner_changed');
  if(!W_SESSION_OWNER||authority?.owner!==W_SESSION_OWNER.username||authority?.ownerGeneration!==W_SESSION_OWNER.generation)return;
  WQ=[];WI=0;WDONE=0;WCORRECT=0;W_EVENTS=[];W_REPEAT_COUNTS={};W_PENDING_ANSWER='';W_PENDING_RESULT=null;W_SELECTED_CHOICE='';W_SELECTED_RATING='';W_SESSION_VIEW=null;
  W_SESSION_ATTEMPT_ID='';W_SESSION_OWNER=null;W_SESSION_STARTED_AT=0;W_MODULE_ATTEMPT_REPORTED=false;W_VIEW='home';W_PLAN_BLOCK_KEY=null;
  W_REPORT_GENERATION+=1;W_TASK_TOKEN+=1;W_TASK_COMMITTED=new Set();W_TASK_ADVANCED=new Set();W_TASK_REVIEWED=new Set();wSetPrimaryAction(null);
  var area=wArea();if(area){delete area.dataset.sessionAttemptId;delete area.dataset.sessionToken;delete area.dataset.sessionIndex;delete area.dataset.sessionPhase;area.replaceChildren()}
  W_TOPUP_GENERATION+=1;W_SCREEN_GENERATION+=1;W_GEN=false;
});
document.addEventListener('keydown',function(event){
  var screen=document.getElementById('scr2');
  if(event.key==='Escape'&&W_VIEW==='detail'&&screen&&screen.classList.contains('on')){
    event.preventDefault();wShowLibrary()}
});
document.addEventListener('input',function(event){if(event.target?.id==='w_session_input')wPersistSession()});
document.addEventListener('aisy:personal-words-changing',function(event){if(!wPrepareCatalogChange())event.preventDefault()});

/* Имена для обработчиков этого экрана: загрузчик кладёт их на window вместе с чанком. */
export {
  WI,WQ,W_SESSION_OWNER,genWords,hasActiveVocabularyPractice,initWords,launchVocabularyPractice,wChooseRecognition,wClearLibraryFilters,wDeletePersonalWord,
  wChooseRussianRating,wCompleteBridge,wCompleteIntroduction,wExtra,wMarkHelp,wNotKnown,wPracticeDifficult,wRender,
  wRevealRussian,wSessionNext,wSetBudget,wSetLibraryFilter,wSetLibrarySearch,wShowHome,wShowKnown,
  wShowLibrary,wOpenFullLibrary,wShowMyWords,wShowTopics,wChooseTopic,wReturnFromAchievements,wPracticeMyWords,wPracticeWord,wSaveToMyWords,wResumePractice,wShowRecognitionFeedback,wShowWord,wSpeakLibraryValue,wStartPractice,wSubmitRecognition,wSubmitRussianRating,wSubmitSession,wToggleExampleTranslation,wTapEnglishText,wToggleTextHelp,
};
