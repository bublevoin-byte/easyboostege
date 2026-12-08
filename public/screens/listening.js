/*
 * Экран «Аудирование» (scr4). Приезжает динамическим import() при первом переходе на него.
 *
 * Проигрыватель и его запасная озвучка остались в оболочке: их настраивает tts.js при старте,
 * и говорение пользуется ими, ни разу не открыв аудирование.
 */
import {registerRouteHook} from '../router.js';
import {illustrationMarkup} from '../aisy-illustrations.js';
import {lPause,lPlayListeningSet,lResume,lStop} from '../tts.js';
import '../modules/listening.js';
import '../modules/exam.js';
import {prepareVoiceTutorContextResult,registerVoiceTutorContextResult} from '../voice-tutor-loader.js';
import {
  LSLOW,L_PLAYSVG,S,SRV,TOKEN,apiGet,apiIsAuthorityFailure,apiResponseOwner,currentOwnerBinding,examModule,gExamFmt,generateAiContent,invalidateLearningAuthority,lSetSlow,lSt,
  lSync,listeningModule,registerAuthorityReset,registerScreenGenerator,rEsc,rWordsHtml,save,setTxt,toast,
} from '../app.js';
import {captureListeningDelivery,createLearningActivityEvidence,prepareLearningActivityRecording} from '../learning-activity-recorder.js';
import {
  interviewSetForLegacyScreen,loadInterviewCatalog,loadMatchingCatalog,loadTrueFalseCatalog,
  matchingSetForLegacyScreen,trueFalseSetForLegacyScreen,
} from '../listening-catalog-contract.js';

/* ===== LISTENING ===== */
const LISTEN={dialog:"— Hi, can I get a coffee and a croissant, please?  — Sure, that's four pounds fifty. Anything else?  — No, that's all, thanks.",
  q1:{o:['В кафе','В магазине','В библиотеке'],a:0},q2:{o:['Чай и тост','Кофе и круассан'],a:1}};
let LIS={title:'Диалог 1 · В кафе',dialog:LISTEN.dialog,q1:{q:'1. Где происходит разговор?',o:LISTEN.q1.o.slice(),a:LISTEN.q1.a},q2:{q:'2. Что заказал мужчина?',o:LISTEN.q2.o.slice(),a:LISTEN.q2.a}};
async function genListening(){
  const authority=currentOwnerBinding(),request=L_VIEW_GENERATION,generation=++L_AI_GENERATION;
  if(!authority||!lRequestCurrent(request,authority))return false;
  let d;
  try{d=await generateAiContent('listening_dialog',{}, {'X-EasyBoost-Expected-Owner':authority.username})}
  catch(error){if(apiIsAuthorityFailure(error))await invalidateLearningAuthority({owner:authority.username,ownerGeneration:authority.generation});throw error}
  if(generation!==L_AI_GENERATION||!lRequestCurrent(request,authority))return false;
  if(apiResponseOwner(d)!==authority.username){await invalidateLearningAuthority({owner:authority.username,ownerGeneration:authority.generation});return false}
  if(!d||!d.dialog||!d.q1||!d.q2)throw 0;
  LIS={title:d.title||'Новый диалог',dialog:d.dialog,q1:{q:d.q1.q||'1.',o:d.q1.o,a:d.q1.a||0},q2:{q:d.q2.q||'2.',o:d.q2.o,a:d.q2.a||0}};
  initListening();return true}
/* Состояние трёх заданий и счётчик прослушиваний живут вместе с экраном. */
let LM=null,LT=null,LI=null,LPLAYS=0,L_OWNER=null,L_CONTEXT_RESULT=null;
let L_VIEW_GENERATION=0,L_AI_GENERATION=0,L_GEN_TIMER=null,L_RESTORE_NOTICE='';
let L_REVISION=0,L_REPLACEMENT=null,L_LEGACY_RESTORE=null;
const L_STORE_ERROR='Не удалось сохранить работу на устройстве. Освободите место и повторите действие.';
const L_REVIEW_ERROR='Результат сохранён. История пока недоступна. Освободите место и нажмите «К каталогу» или повторно откройте разбор.';
const L_STALE='В другой вкладке есть более свежая версия. Показана сохранённая работа.';
function lSameOwner(left,right){return Boolean(left&&right&&left.username===right.username&&left.generation===right.generation)}
function lArea(){return document.getElementById('l_area')}
function lIllustration(scene,size='small',className='aisy-learning-feedback-art'){return typeof illustrationMarkup==='function'?illustrationMarkup(scene,{size:size,className:className}):''}
function lDock(){return document.getElementById('l_action_dock')}
function lNetworkState(state,copy){var status=document.getElementById('l_network_state');if(!status)return;
  status.dataset.networkState=state||'';status.textContent=copy||'';status.hidden=!copy}
function lProgress(completed,total,label){var value=Math.max(0,Math.min(100,Math.round(Number(completed||0)/Math.max(1,Number(total)||1)*100)));
  var progress=document.querySelector('#scr4 .learning-route__progress');if(progress){progress.setAttribute('aria-label',label||'Прогресс аудирования');progress.setAttribute('aria-valuenow',String(value))}
  var bar=document.getElementById('l_bar');if(bar)bar.style.width=Math.max(2,value)+'%'}
function lTimerSemantics(running){var timer=document.getElementById('l_today');if(!timer)return;
  if(!running)lClockStatus();
  timer.setAttribute('role',running?'timer':'status');timer.setAttribute('aria-live',running?'off':'polite')}
function lClockStatus(state,copy=''){var status=document.getElementById('l_clock_state');if(!status)return;
  status.dataset.clockState=state||'';status.hidden=!copy;
  if(status.textContent!==copy)status.textContent=copy}
function lRouteCurrent(){var screen=document.getElementById('scr4');return Boolean(screen&&(typeof screen.classList?.contains!=='function'||screen.classList.contains('on')))}
function lRequestCurrent(request,authority){return request===L_VIEW_GENERATION&&lRouteCurrent()&&lSameOwner(authority,currentOwnerBinding())}
function lSessionCurrent(session){return Boolean(session&&lRequestCurrent(session.viewGeneration,session.authority))}
function lVoiceOwnerError(error,authority){if((apiIsAuthorityFailure(error)||error?.code==='OWNER_CHANGED')&&authority)return invalidateLearningAuthority({owner:authority.username,ownerGeneration:authority.generation})}
function lSetDock(markup){var host=lDock();if(!host)return;host.innerHTML=markup||'';host.hidden=!markup}
function lPrimary(handler,label,disabled){return '<button class="aisy-button learning-primary" type="button" onclick="'+handler+'"'+(disabled?' disabled':'')+'>'+label+'</button>'}
function lSecondary(handler,label){return '<button class="aisy-button aisy-button--secondary" type="button" onclick="'+handler+'">'+label+'</button>'}
function lRadioAttrs(selected,index,hasSelection){return ' tabindex="'+(selected||(!hasSelection&&index===0)?'0':'-1')+'" onkeydown="lRadioKey(event,this)"'}
function lRadioKey(event,button){if(!['ArrowLeft','ArrowUp','ArrowRight','ArrowDown','Home','End'].includes(event.key))return;
  var radios=Array.from(button.closest('[role="radiogroup"]')?.querySelectorAll('[role="radio"]:not(:disabled)')||[]);if(!radios.length)return;
  var index=radios.indexOf(button),next=event.key==='Home'?0:event.key==='End'?radios.length-1:(index+(event.key==='ArrowLeft'||event.key==='ArrowUp'?-1:1)+radios.length)%radios.length;
  event.preventDefault();radios[next].focus();radios[next].click()}
function hasActiveListeningPractice(){var owner=currentOwnerBinding();
  return Boolean(owner&&lRead(owner)?.runner?.phase==='question')}
/* ===== LISTENING v2: задания 1, 2, 3-9 + озвучка по ролям ===== */
const L_M=[
{st:['Music helps this speaker to relax.','This speaker prefers active holidays.','This speaker enjoys cooking for the family.','This speaker spends a lot of time reading.','This speaker dreams of travelling abroad.'],
 sp:[
 {t:'After school I always put on my headphones. When I listen to my favourite songs, all my problems disappear and I feel calm again.'},
 {t:'On holidays I never stay at home. My family goes hiking in the mountains, and in summer we swim and ride bikes all day long.'},
 {t:'Every weekend I try a new recipe. My parents say my pancakes are the best, and I love making dinner for everybody on Sundays.'},
 {t:'I can spend the whole evening with a good detective story. Last month I read five books, and my room looks like a small library.'}],
 a:[0,1,2,3],
 k:['listen to songs → feel calm — музыка помогает расслабиться.','hiking, swim, ride bikes — активный отдых.','a new recipe, making dinner for everybody — готовит для семьи.','detective story, read five books — много читает.']},
{st:['The speaker finds exams stressful.','The speaker likes studying with friends.','The speaker is happy with a new school subject.','The speaker complains about too much homework.','The speaker wants to change schools.'],
 sp:[
 {t:'Before every test my hands shake and I cannot sleep well. Even when I know the material, I am still afraid of getting a bad mark.'},
 {t:'It is boring to do exercises alone. When my classmates come to my place, we explain difficult things to each other and studying becomes fun.'},
 {t:'This year we started learning economics. The lessons are so interesting that I even read extra articles at home.'},
 {t:'Teachers give us so many tasks that I sit at my desk till late evening. I have almost no time for walks or sport.'}],
 a:[0,1,2,3],
 k:['hands shake, afraid of a bad mark — экзамены вызывают стресс.','with classmates studying becomes fun — любит заниматься с друзьями.','started learning economics, so interesting — рад новому предмету.','so many tasks, no time for walks — жалуется на объём домашки.']}
];
const L_TF=[
{d:[
 {s:0,t:'Hi Kate! Are you free on Saturday? There is a new science museum in the city centre.'},
 {s:1,t:'Oh, I have heard about it! Tickets are half price for students, right?'},
 {s:0,t:'Exactly, five pounds instead of ten. My brother went last week and loved the space hall.'},
 {s:1,t:'Great. Shall we go in the morning? In the afternoon I have a piano lesson.'},
 {s:0,t:'Morning works for me. Let us meet at the bus stop at ten.'},
 {s:1,t:'Perfect. I will bring my camera — I hope taking photos is allowed there.'}],
 st:[
 {t:'The museum is in the city centre.',a:0,ev:'There is a new science museum in the city centre.',e:'Прямо сказано в первой реплике.'},
 {t:'Students pay ten pounds for a ticket.',a:1,ev:'…five pounds instead of ten.',e:'Для студентов полцены — пять фунтов, а не десять → False.'},
 {t:'The boy’s brother has already been to the museum.',a:0,ev:'My brother went last week and loved the space hall.',e:'Брат ходил на прошлой неделе → True.'},
 {t:'Kate is busy on Saturday afternoon.',a:0,ev:'In the afternoon I have a piano lesson.',e:'Днём у Кейт урок фортепиано → True.'},
 {t:'Taking photos is allowed in the museum.',a:2,ev:'I hope taking photos is allowed there.',e:'Кейт только НАДЕЕТСЯ — разрешено или нет, в диалоге не сказано → Not stated.'}]},
{d:[
 {s:1,t:'Tom, you look tired today. Is everything OK?'},
 {s:0,t:'We got a puppy two days ago, and he cries every night. I get up three or four times to calm him down.'},
 {s:1,t:'Poor you! What breed is he?'},
 {s:0,t:'A beagle. He is only two months old, but he is very clever. He already knows his name — Rex.'},
 {s:1,t:'My cat never comes when I call her. By the way, who walks him in the morning?'},
 {s:0,t:'My dad does, before work. And I walk him after school. The vet says short walks are better for puppies.'}],
 st:[
 {t:'Tom got his puppy two days ago.',a:0,ev:'We got a puppy two days ago…',e:'Прямое совпадение с репликой Тома.'},
 {t:'The puppy sleeps well at night.',a:1,ev:'…he cries every night. I get up three or four times…',e:'Щенок плачет по ночам → False.'},
 {t:'Rex is six months old.',a:1,ev:'He is only two months old…',e:'Ему два месяца, а не шесть → False.'},
 {t:'The girl’s cat comes when she calls it.',a:1,ev:'My cat never comes when I call her.',e:'Кошка никогда не приходит → False.'},
 {t:'Tom’s dad walks the puppy in the park.',a:2,ev:'My dad does, before work.',e:'Папа гуляет утром, но ГДЕ — не говорится → Not stated.'}]}
];
const L_IN=[
{d:[
 {s:1,t:'Today our guest is Alex, a young swimmer who won the regional championship. Alex, when did you start swimming?'},
 {s:0,t:'When I was six. My mum took me to the pool because I was often ill, and doctors advised sport.'},
 {s:1,t:'Do you train every day?'},
 {s:0,t:'Five times a week, early in the morning before school. On Sundays I always rest — my coach says rest is part of training.'},
 {s:1,t:'What was the hardest moment in your career?'},
 {s:0,t:'Last year I broke my arm and missed four months. I thought about leaving sport, but my team supported me.'},
 {s:1,t:'And what are your plans?'},
 {s:0,t:'I dream of the national team, but first I want to win the city cup in May.'}],
 qs:[
  {q:'Why did Alex start swimming?',o:['Doctors recommended sport','His friends invited him','He watched it on TV'],a:0,ev:'…I was often ill, and doctors advised sport.',e:'Причина — совет врачей из-за частых болезней.',voice:{id:'listening.alex-swimming.reason',revision:1}},
 {q:'How often does Alex train?',o:['Every day','Five times a week','Only at weekends'],a:1,ev:'Five times a week, early in the morning before school.',e:'Пять раз в неделю, воскресенье — отдых.'},
 {q:'What happened to Alex last year?',o:['He left his team','He broke his arm','He lost the championship'],a:1,ev:'Last year I broke my arm and missed four months.',e:'Сломал руку и пропустил четыре месяца.'},
 {q:'What does Alex want to do first?',o:['Join the national team','Win the city cup','Become a coach'],a:1,ev:'…but first I want to win the city cup in May.',e:'Сначала — кубок города, сборная — мечта на потом.'}]},
{d:[
 {s:0,t:'Our guest today is Lena, who runs a popular blog about school life. Lena, how did it all begin?'},
 {s:1,t:'Two years ago I started posting short videos with study tips. At first only my classmates watched them.'},
 {s:0,t:'And now you have thousands of followers! How much time does the blog take?'},
 {s:1,t:'About two hours a day. I film in the evening and edit videos at the weekend. My parents help me with the camera.'},
 {s:0,t:'Has the blog changed your life?'},
 {s:1,t:'Yes, I have become more confident. But my marks went down a little last term, so now I plan my time more carefully.'},
 {s:0,t:'What advice can you give to beginners?'},
 {s:1,t:'Do not copy others. Viewers feel when you are honest, and honesty works better than expensive equipment.'}],
 qs:[
 {q:'When did Lena start her blog?',o:['Two years ago','Two months ago','Last term'],a:0,ev:'Two years ago I started posting short videos…',e:'Прямо названо в начале интервью.'},
 {q:'Who helps Lena with her blog?',o:['Her classmates','Her parents','Her teachers'],a:1,ev:'My parents help me with the camera.',e:'С камерой помогают родители.'},
 {q:'What problem did the blog cause?',o:['She lost her friends','Her marks got worse','She stopped sleeping'],a:1,ev:'…my marks went down a little last term…',e:'Оценки немного снизились — пришлось планировать время.'},
 {q:'What does Lena advise beginners?',o:['To buy a good camera','To copy popular bloggers','To be honest'],a:2,ev:'…honesty works better than expensive equipment.',e:'Главный совет — честность, а не дорогая техника.'}]}
];
let L_MATCHING_CATALOG=[],L_MATCHING_CATALOG_LOAD=null,L_TRUE_FALSE_CATALOG=[],L_TRUE_FALSE_CATALOG_LOAD=null;
let L_INTERVIEW_CATALOG=[],L_INTERVIEW_CATALOG_LOAD=null;
let L_MATCHING_CATALOG_READY=false,L_TRUE_FALSE_CATALOG_READY=false,L_INTERVIEW_CATALOG_READY=false;
const L_VOICE_RESULT_SETS=[
  {id:'listening.exam.interview.alex',items:['listening.alex-swimming.reason','listening.alex-swimming.frequency','listening.alex-swimming.injury','listening.alex-swimming.first-plan']},
  {id:'listening.exam.interview.lena',items:['listening.lena-blog.started','listening.lena-blog.helpers','listening.lena-blog.problem','listening.lena-blog.advice']},
];
L_VOICE_RESULT_SETS.forEach(function(resultSet,setIndex){
  L_IN[setIndex].voice={id:resultSet.id,revision:1};
  resultSet.items.forEach(function(itemId,itemIndex){L_IN[setIndex].qs[itemIndex].voice={id:itemId,revision:1}});
});
function lAnim(){var target=lArea()?.querySelector('.listening-view');if(!target)return;
  target.classList.remove('learning-view-enter');void target.offsetWidth;target.classList.add('learning-view-enter')}
function lFocusViewHeading(){queueMicrotask(function(){var container=lArea(),heading=container?.querySelector('.learning-view-title');if(!heading)return;container.scrollTop=0;heading.tabIndex=-1;heading.focus({preventScroll:true})})}
function lSelectCatalogSet(pool,format,progress){var history=progress.listeningPilotHistory;
  var set=listeningModule.selectCatalogSet(pool,history,format,Date.now())||pool[0];
  progress.listeningPilotHistory=listeningModule.rememberCatalogSelection(history,format,set);return set}
function lAttemptEvidence(format,set,startedAt,history){var evidence=createLearningActivityEvidence({module:'listening',
  activityId:listeningModule.activityId(format),mode:'listening_'+format,source:listeningModule.sourceOf(set),startedAt:startedAt});
  evidence.helpUsed=listeningModule.catalogAttemptIsAssisted(history,set);return evidence}
function lHelp(){return{slowPlayback:false,additionalPlaybacks:0,synthFallback:false}}
function lSetReference(set){
  if(!set||typeof set.id!=='string'||!Number.isSafeInteger(set.revision))return null;
  return{id:set.id,revision:set.revision,...(Array.isArray(set.order)?{order:set.order.slice()}:{})};
}
function lRestoreSet(reference,pool,matching=false){
  if(!reference)return null;
  var set=pool.find(function(item){return item.id===reference.id&&item.revision===reference.revision});if(!set)return null;
  if(!matching)return set;
  var order=reference.order;
  if(!Array.isArray(order)||order.length!==set.st.length||new Set(order).size!==order.length||order.some(function(index){return!Number.isInteger(index)||index<0||index>=order.length}))return null;
  var inverse=[];order.forEach(function(original,index){inverse[original]=index});
  return{...set,order:order.slice(),st:order.map(function(index){return set.st[index]}),a:set.a.map(function(answer){return inverse[answer]}),
    ...(Array.isArray(set.evidence)?{evidence:set.evidence.map(function(item){return{...item,statementIndex:inverse[item.statementIndex]}})}:{})};
}
function lValidAnswers(answers,count,max,unique=false){return Array.isArray(answers)&&answers.length===count
  &&answers.every(function(answer){return answer===null||Number.isInteger(answer)&&answer>=0&&answer<max})
  &&(!unique||new Set(answers.filter(function(answer){return answer!==null})).size===answers.filter(function(answer){return answer!==null}).length)}
function lValidHelp(value){return Boolean(value&&typeof value.slowPlayback==='boolean'&&typeof value.synthFallback==='boolean'
  &&Number.isInteger(value.additionalPlaybacks)&&value.additionalPlaybacks>=0&&value.additionalPlaybacks<=10000)}
function lValidEvidence(value){return Boolean(value&&typeof value.id==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu.test(value.id)
  &&Number.isFinite(value.startedAt)&&value.startedAt>0&&typeof value.helpUsed==='boolean')}
function lValidInterviewAnswers(answers,questions){
  return Array.isArray(answers)&&answers.length===questions.length&&answers.every(function(answer,index){
    return answer===null||Number.isInteger(answer)&&answer>=0&&answer<questions[index].o.length;
  });
}
function lReviewHistory(){return Array.isArray(S?.listeningReviewHistory)?S.listeningReviewHistory:[]}
function lSnapshotId(snapshot){return snapshot?.kind==='exam'?snapshot.evidence?.gist?.id:snapshot?.evidence?.id}
function lSavedReview(id,owner){
  return lReviewHistory().find(function(review){return review.phase==='result'&&lSnapshotId(review)===id&&lSameOwner(review.owner,owner)});
}
function lArchive(snapshot){
  if(snapshot?.phase!=='result')return true;
  var reviews=lReviewHistory(),id=lSnapshotId(snapshot);
  if(!id||!window.EasyBoostStore.saveListeningReview(snapshot.owner,snapshot))return false;
  if(!reviews.some(function(review){return lSnapshotId(review)===id&&lSameOwner(review.owner,snapshot.owner)}))
    S.listeningReviewHistory=[snapshot,...reviews].slice(0,12);
  return true;
}
function lRead(owner){return owner&&window.EasyBoostStore.readListeningWorkflow(owner)}
function lAdopt(record){
  if(!record||!S)return;
  L_REVISION=record.revision;S.listeningRunner=record.runner;
  Object.assign(S,record.progress);
}
function lProgressState(record){
  return {lis:listeningModule.normalizeState(record.progress?.lis??S.lis),
    lisExam:record.progress?.lisExam??S.lisExam,
    listeningPilotHistory:listeningModule.normalizeHistory(record.progress?.listeningPilotHistory??S.listeningPilotHistory)};
}
function lConflict(record){
  lStopListening();if(LE?.iv)clearInterval(LE.iv);
  L_VIEW_GENERATION++;LE=null;LM=null;LT=null;LI=null;L_CONTEXT_RESULT=null;lAdopt(record);
  if(lRouteCurrent()){lHub();lNetworkState('conflict',L_STALE)}
  return false;
}
function lWithWorkflow(action,{hidden=false,expected,quiet=false,canCommit}={}){
  var owner=currentOwnerBinding(),view=L_VIEW_GENERATION;if(!owner)return false;
  function failure(){if(!quiet&&lRequestCurrent(view,owner))lNetworkState('error',L_STORE_ERROR);return false}
  var result=window.EasyBoostStore.withListeningWorkflow(owner,function(record,token){
    if(!lSameOwner(owner,currentOwnerBinding())||(!hidden&&!lRequestCurrent(view,owner))
      ||(canCommit&&canCommit()!==true))return false;
    if(!record)return failure();
    if(record.revision!==(expected??L_REVISION))return hidden?false:lConflict(record);
    return action({owner:owner,record:record,token:token,quiet:quiet});
  });
  return result?.then?result.then(function(value){
    return value?.status==='storage_unavailable'?failure():value;
  },failure):result;
}
function lCommit(work,runner,progress=work.record.progress,pending=work.record.pending,disputedReceipts){
  var stored=window.EasyBoostStore.commitListeningWorkflow(work.owner,work.record.revision,
    {runner:runner,progress:progress,pending:pending,disputedReceipts:disputedReceipts},work.token);
  if(stored.status==='stale')return lConflict(stored.record);
  if(stored.status!=='saved'){if(!work.quiet&&lRouteCurrent())lNetworkState('error',L_STORE_ERROR);return false}
  work.record=stored.record;lAdopt(stored.record);return true;
}
function lSnapshot(session,plays=LPLAYS){
  var exam=Boolean(session.m&&session.tf&&session.iq),sets=exam?[lSetReference(session.m),lSetReference(session.tf),lSetReference(session.iq)]:[lSetReference(session.set)];
  if(sets.some(function(set){return!set}))return null;
  var kind=exam?'exam':session.kind||(session===LM?'matching':session===LT?'true_false':'interview');
  var end=Number.isFinite(session.finishedAt)?session.finishedAt:null;
  return {schema:'listening-runner-v1',owner:{...session.authority},kind:kind,sets:sets,
    phase:session.finished||session.done?'result':'question',help:JSON.parse(JSON.stringify(session.help)),evidence:JSON.parse(JSON.stringify(session.evidence)),
    ...(session.adaptiveBinding?{adaptiveBinding:session.adaptiveBinding}:{}),
    ...(end!==null?{finishedAt:end}:{}),
    ...(exam?{stage:session.stage,answers:[session.selM.slice(),session.selT.slice(),session.selI.slice()],plays:session.plays.slice(),
      elapsedMs:session.finished?session.elapsedMs:lExamElapsed(session)}:{answers:[session.sel.slice()],plays:[plays]})};
}
function lSessionId(session){return session?.evidence?.gist?.id??session?.evidence?.id}
function lPersistRunner(session=LE||LM||LT||LI,work){
  if(!session||session.archived||!S||!lSameOwner(session.authority,currentOwnerBinding()))return false;
  if(!work)return lWithWorkflow(function(current){return lPersistRunner(session,current)});
  if(work.record.runner&&(work.record.runner.phase!=='question'||lSnapshotId(work.record.runner)!==lSessionId(session)))return false;
  var snapshot=lSnapshot(session);return snapshot?lCommit(work,snapshot):false;
}
function lEvidenceEntry(evidence,result,owner,delivery){return {id:evidence.id,evidence:{...evidence,ownerBinding:owner},result:result,delivery:delivery}}
function lCompletionLock(session,evidence,action){
  return Promise.all(evidence.map(function(item){
    if(session.adaptiveBinding)return {path:'adaptive',activityId:item.activityId,...session.adaptiveBinding};
    return captureListeningDelivery(item.activityId);
  })).then(function(deliveries){
    if(!lSessionCurrent(session))return false;
    return lWithWorkflow(function(work){return action(work,deliveries)});
  },function(){
    if(lSessionCurrent(session))lNetworkState('error',L_STORE_ERROR);
    return false;
  });
}
function lFlushEvidence(){
  if(lRead(currentOwnerBinding())?.pending.length)void window.EasyBoostStore.sync?.flush?.().catch(function(){});
}
function lDecodeRunner(snapshot){
  if(!snapshot||snapshot.schema!=='listening-runner-v1'||!lSameOwner(snapshot.owner,currentOwnerBinding())
    ||!['exam','matching','true_false','interview'].includes(snapshot.kind)||!['question','result'].includes(snapshot.phase)
    ||(snapshot.adaptiveBinding!=null&&!lAdaptiveBinding(snapshot.adaptiveBinding)))return null;
  var kind=snapshot.kind,exam=kind==='exam',sets=snapshot.sets,plays=snapshot.plays,answers=snapshot.answers;
  var expected=exam?3:1;
  if(!Array.isArray(sets)||sets.length!==expected||!Array.isArray(answers)||answers.length!==expected
    ||!Array.isArray(plays)||plays.length!==expected||!plays.every(function(value){return Number.isInteger(value)&&value>=0&&value<=(exam?2:10000)})
    ||!snapshot.help||!snapshot.evidence)return null;
  var m=(exam||kind==='matching')?lRestoreSet(sets[0],lMatchingPool(),true):null;
  var tf=(exam||kind==='true_false')?lRestoreSet(sets[exam?1:0],lTrueFalsePool()):null;
  var iq=(exam||kind==='interview')?lRestoreSet(sets[exam?2:0],lInterviewPool()):null;
  var valid=exam?Boolean(m&&tf&&iq&&Number.isInteger(snapshot.stage)&&snapshot.stage>=0&&snapshot.stage<3&&Number.isFinite(snapshot.elapsedMs)&&snapshot.elapsedMs>=0
    &&lValidAnswers(answers[0],m.sp.length,m.st.length,true)&&lValidAnswers(answers[1],tf.st.length,3)&&lValidInterviewAnswers(answers[2],iq.qs))
    :Boolean(m?lValidAnswers(answers[0],m.sp.length,m.st.length,true):tf?lValidAnswers(answers[0],tf.st.length,3):iq&&lValidInterviewAnswers(answers[0],iq.qs));
  if(valid&&snapshot.phase==='result')valid=answers.every(function(values){return!values.includes(null)});
  if(valid)valid=exam?Boolean(lValidEvidence(snapshot.evidence.gist)&&lValidEvidence(snapshot.evidence.detail)&&lValidHelp(snapshot.help.matching)&&lValidHelp(snapshot.help.true_false)&&lValidHelp(snapshot.help.interview)):Boolean(lValidEvidence(snapshot.evidence)&&lValidHelp(snapshot.help));
  return valid?{exam:exam,m:m,tf:tf,iq:iq}:null;
}
function lRestoreRunner(record=lRead(currentOwnerBinding())){
  if(!record)return false;
  lAdopt(record);lFlushEvidence();
  var snapshot=record.runner;if(!snapshot)return false;
  var sets=lDecodeRunner(snapshot);
  if(!sets){
    void lWithWorkflow(function(work){return lCommit(work,null)},{expected:record.revision});
    L_RESTORE_NOTICE='Сохранённая попытка устарела или относится к другому аккаунту. Начните новый комплект.';
    return false;
  }
  var legacy=lLegacyCompletion(record,sets);
  if(legacy?.review&&navigator.onLine===false){lHub();return true}
  if(lNeedsLegacyRecovery(legacy)){lRecoverLegacy(record,legacy);return true}
  lStopListening();
  lShowRunner(snapshot,sets);
  if(!lArchive(snapshot))lNetworkState('error',L_REVIEW_ERROR);
  else lNetworkState('restored',snapshot.phase==='result'?'Сохранённый разбор восстановлен.':'Ответы и прослушивания восстановлены. Запись нужно включить заново; начатое ранее прослушивание уже учтено.');
  return true;
}
function lExactLegacyReview(record){
  var snapshot=record?.runner;
  if(record?.revision!==0||snapshot?.phase!=='question')return null;
  var review=lSavedReview(lSnapshotId(snapshot),snapshot.owner);
  return review?.kind===snapshot.kind&&lDecodeRunner(review)
    &&JSON.stringify(review.sets)===JSON.stringify(snapshot.sets)
    &&(snapshot.kind!=='exam'||review.evidence.detail.id===snapshot.evidence?.detail?.id)?review:null;
}
function lArchivedAnswersDiffer(snapshot,review){
  return Boolean(review&&JSON.stringify(review.answers)!==JSON.stringify(snapshot.answers));
}
function lNeedsLegacyRecovery(legacy){
  return legacy&&(legacy.review||legacy.localCompletion||SRV&&navigator.onLine!==false);
}
function lLegacyCompletion(record,sets){
  var snapshot=record.runner;
  if(record.revision!==0||snapshot.phase!=='question')return null;
  var review=lExactLegacyReview(record),result=review||snapshot;
  if(result.answers.some(function(group){return group.includes(null)}))return null;
  var {exam,m,tf,iq}=sets,evidence=exam?[result.evidence.gist,result.evidence.detail]:[result.evidence];
  var parts=[m&&{key:'m',format:'matching',set:m,answers:m.a,max:lMatchingMax(m)},
    tf&&{key:'tf',format:'true_false',set:tf,answers:tf.st.map(function(item){return item.a}),max:tf.st.length},
    iq&&{key:'iq',format:'interview',set:iq,answers:iq.qs.map(function(item){return item.a}),max:iq.qs.length}].filter(Boolean);
  parts.forEach(function(part,index){part.score=listeningModule.scoreSelections(result.answers[index],part.answers)});
  var progress=record.legacySnapshot||{},history=listeningModule.normalizeHistory(progress.listeningPilotHistory);
  var rows=snapshot.sets.map(function(set,index){
    var row=history.items[set.id+'@'+set.revision];
    return row?.transcriptExposed&&row.lastAttemptAt>=evidence[0].startedAt
      &&row.lastScore===parts[index].score&&row.lastMaxScore===parts[index].max?row:null;
  });
  var finishedAt=Math.max(0,...rows.map(function(row){return row?.lastAttemptAt||0}));
  var savedRows=rows.map(function(row){return row?.lastAttemptAt===finishedAt});
  // R1 presents the training set before it creates the attempt. A later
  // presentation belongs to another opening, even when its score is equal.
  var presentedAt=history.presented[snapshot.sets[0].id+'@'+snapshot.sets[0].revision]?.presentedAt;
  var localCompletion=savedRows.every(Boolean)&&(exam||!(presentedAt>evidence[0].startedAt));
  var scores=exam?{matching:parts[0].score,matchingMax:parts[0].max,
    trueFalse:parts[1].score,trueFalseMax:parts[1].max,interview:parts[2].score,interviewMax:parts[2].max}:null;
  return {snapshot:snapshot,review:review,evidence:evidence,parts:parts,scores:scores,progress:progress,localCompletion:localCompletion,
    savedRows:savedRows,finishedAt:finishedAt};
}
function lLegacyScores(legacy,elapsedMs){
  return legacy.scores?listeningModule.examEvidenceSlices(legacy.scores,elapsedMs)
    :[{score:legacy.parts[0].score,maxScore:legacy.parts[0].max,durationMs:elapsedMs}];
}
function lReconcileLegacyProgress(legacy,server,finishedAt){
  var local=legacy.progress,exam=Boolean(legacy.scores);
  var history=listeningModule.normalizeHistory(local.listeningPilotHistory);
  var served=listeningModule.normalizeHistory(server.listeningPilotHistory);
  var known=listeningModule.normalizeState({...local.lis}),remote=listeningModule.normalizeState({...server.lis});
  // In R1 the first exam history write saves all answer totals. The exam
  // completion counters are written later, but an intervening R1 launch can
  // hydrate the same submission's completed counters back into this snapshot.
  var localExam=local.lisExam;
  var exams=Number(localExam?.n)||0;
  var savedParts=Object.values(history.items).reduce(function(total,row){return total+row.attempts},0);
  // A training completion accounts for one history entry and an exam for three.
  var countedLocally=exams>0&&savedParts===known.done+2*exams;
  var countedRemotely=Number(server.lisExam?.n)>0&&remote.done>=server.lisExam.n
    &&legacy.parts.every(function(part){
      var row=served.items[part.set.id+'@'+part.set.revision];
      return row?.lastAttemptAt===finishedAt&&row.lastScore===part.score&&row.lastMaxScore===part.max;
    });
  var creditExam=exam&&!(legacy.localCompletion&&(countedLocally||countedRemotely));
  if(creditExam||(!exam&&!legacy.localCompletion))known.done++;
  if(creditExam)localExam=examModule.record(localExam,legacy.parts.reduce(function(total,part){return total+part.score},0));
  var answersCounted=legacy.savedRows.some(Boolean);
  legacy.parts.forEach(function(part,index){
    if(!answersCounted){
      known[part.key]={ok:(known[part.key].ok||0)+part.score,tot:(known[part.key].tot||0)+part.answers.length};
    }
    if(!legacy.savedRows[index]){
      var help=(legacy.review||legacy.snapshot).help;
      history=listeningModule.recordCatalogAttempt(history,part.set,{score:part.score,maxScore:part.max,attemptedAt:finishedAt,
        transcriptExposed:true,help:exam?help[part.format]:help});
    }
  });
  var lis={...remote,done:Math.max(known.done,remote.done)};
  var changed=lis.done!==remote.done;
  for(var kind of ['m','tf','iq']){
    lis[kind]={...remote[kind],ok:Math.max(known[kind].ok||0,remote[kind].ok||0),tot:Math.max(known[kind].tot||0,remote[kind].tot||0)};
    if(lis[kind].ok!==remote[kind].ok||lis[kind].tot!==remote[kind].tot)changed=true;
  }
  for(var [key,row] of Object.entries(history.items)){
    var before=served.items[key];
    if(!before||row.lastAttemptAt>before.lastAttemptAt){served.items[key]=row;changed=true}
  }
  var lisExam=server.lisExam;
  if((localExam?.n||0)>(lisExam?.n||0)){lisExam=localExam;changed=true}
  else if((localExam?.best||0)>(lisExam?.best||0)){lisExam={...lisExam,best:localExam.best};changed=true}
  if(server.prog?.listen!==listeningModule.summary(lis).accuracy)changed=true;
  return {progress:{lis:lis,listeningPilotHistory:served,...(lisExam?{lisExam:lisExam}:{})},changed:changed};
}
async function lLegacyProgress(owner){
  var progress=await apiGet('/api/v1/progress',{headers:{'X-EasyBoost-Expected-Owner':owner.username}});
  if(apiResponseOwner(progress)!==owner.username)throw new Error('OWNER_CHANGED');
  return progress;
}
function lLegacyDeliveries(legacy,receipts,recovered,elapsedMs,owner){
  return lLegacyScores(legacy,elapsedMs).flatMap(function(result,index){
    if(receipts[index]&&!recovered.changed)return [];
    var evidence={...legacy.evidence[index],reported:false};
    if(legacy.scores)evidence.metadata={...evidence.metadata,rewardKind:'full_section',rewardSessionId:legacy.evidence[0].id};
    return [lEvidenceEntry(evidence,result,owner,{path:receipts[index]?'confirmed':'ordinary'})];
  });
}
function lRecoverLegacy(record,legacy,nextKind,decision){
  var snapshot=legacy.snapshot,owner=snapshot.owner,view=++L_VIEW_GENERATION;
  lStopListening();if(LE?.iv)clearInterval(LE.iv);LE=LM=LT=LI=null;L_CONTEXT_RESULT=null;
  var request={owner:owner,view:view};L_LEGACY_RESTORE=request;
  function current(){return L_LEGACY_RESTORE===request&&lRequestCurrent(view,owner)}
  function show(waiting,detail){
    lTimerSemantics(false);setTxt('l_today','Сохранённая работа');lNetworkState();
    lArea().innerHTML=lStatus(waiting?'loading':'offline','Восстанавливаем сохранённый результат',
      detail||(waiting?'Проверяем подтверждение сдачи.':'Подключитесь к сети, чтобы восстановить разбор.'));
    lSetDock('<div class="listening-dock-actions">'+lSecondary('lHub()','К каталогу')
      +(waiting?'':lPrimary('lRetryLegacy()','Повторить проверку',false))+'</div>');
    lFocusViewHeading();
  }
  request.retry=function(){return lRecoverLegacy(record,legacy,nextKind,decision)};
  if(!SRV||navigator.onLine===false){show(false);return}
  show(true);
  void (async function(){
    await window.EasyBoostStore.sync.flush();
    if(!current())return;
    var receipts=await Promise.all(legacy.evidence.map(async function(evidence){
      var response=await apiGet('/api/v1/listening/attempts/'+evidence.id+'/receipt',{
        headers:{'X-EasyBoost-Expected-Owner':owner.username}});
      if(apiResponseOwner(response)!==owner.username||response?.id!==evidence.id)throw new Error('OWNER_CHANGED');
      return response.receipt;
    }));
    if(!current())return;
    var expected=lLegacyScores(legacy,0);
    var hasReceipt=receipts.some(Boolean);
    var receiptMismatch=receipts.some(function(receipt,index){return receipt&&(receipt.activity!==legacy.evidence[index].activityId
      ||receipt.score!==expected[index].score||receipt.maxScore!==expected[index].maxScore
      ||!Number.isFinite(receipt.durationMs)||receipt.durationMs<0)});
    var dispute=lArchivedAnswersDiffer(snapshot,legacy.review)||receiptMismatch;
    var queued=window.EasyBoostStore.sync.pendingModuleAttempts();
    if(!receiptMismatch&&legacy.evidence.some(function(evidence,index){return !receipts[index]&&queued.some(function(row){return row.id===evidence.id})})){
      show(false,'Сохранённая сдача ещё отправляется. Повторите проверку, когда очередь освободится.');return;
    }
    if(!hasReceipt&&(legacy.localCompletion||legacy.review)&&!decision){
      request.resolve=function(submitted){if(current()&&(submitted||!legacy.review))return lRecoverLegacy(record,legacy,nextKind,submitted?'submitted':'draft')};
      lArea().innerHTML=lStatus('recovery','Сдача не подтверждена сервером',
        legacy.review?'На устройстве сохранён разбор. Если вы уже сдавали эту работу, можно восстановить сдачу по исходным ответам.'
          :'В статистике есть результат этого комплекта. Если вы уже сдавали эту работу, разбор можно восстановить с прежним зачётом.');
      lSetDock('<div class="listening-dock-actions listening-dock-actions--recovery">'+lSecondary('lHub()','К каталогу')
        +(legacy.review?'':lSecondary('lResolveLegacy(false)','Продолжить черновик'))
        +lPrimary('lResolveLegacy(true)','Я уже сдавал эту работу',false)+'</div>');
      lFocusViewHeading();
      return;
    }
    var restored=dispute?null:snapshot,recovered=null,pending=[];
    // A matching receipt corroborates the exact archived result even if the
    // other exam part never entered the old queue. Keep the newer draft separately.
    var confirmedCredit=hasReceipt&&!receiptMismatch;
    if(confirmedCredit||(!hasReceipt&&decision==='submitted')){
      var finish=lLegacyFinishedAt(legacy,receipts);
      var received=receipts.filter(Boolean),recordedMs=received.reduce(function(total,receipt){return total+receipt.durationMs},0);
      var exam=Boolean(legacy.scores),elapsedMs=received.length===receipts.length?recordedMs
        :exam?(legacy.review?.elapsedMs??Math.max(snapshot.elapsedMs,received.length?Math.round(recordedMs*(expected[0].maxScore+expected[1].maxScore)/received[0].maxScore):0))
          :Math.max(0,finish-legacy.evidence[0].startedAt);
      if(!dispute)restored={...(legacy.review||snapshot),phase:'result',finishedAt:finish,...(exam?{elapsedMs:elapsedMs}:{})};
      var progress=await lLegacyProgress(owner);
      if(!current())return;
      recovered=lReconcileLegacyProgress(legacy,progress,finish);
      pending=lLegacyDeliveries(legacy,receipts,recovered,elapsedMs,owner);
    }
    var summaries=dispute?receipts.map(function(receipt,index){
      if(receipt)return {score:receipt.score,maxScore:receipt.maxScore};
      return !hasReceipt?{score:expected[index].score,maxScore:expected[index].maxScore,localOnly:true}:null;
    }):undefined;
    var restoredLocally=await lWithWorkflow(function(work){
      if(!current()||lSnapshotId(work.record.runner)!==lSnapshotId(snapshot)
        ||!lCommit(work,restored,recovered?.progress||work.record.progress,[...work.record.pending,...pending],summaries))return false;
      return true;
    },{expected:record.revision});
    if(restoredLocally&&lSameOwner(owner,currentOwnerBinding())){if(recovered)lSync();lFlushEvidence()}
    if(!current())return;
    if(!restoredLocally){show(false);lNetworkState('error',L_STORE_ERROR);return}
    if(dispute){
      lHub();
      lNetworkState('restored',hasReceipt?'Серверный результат сохранён. Другой вариант ответов можно открыть отдельно в каталоге.'
        :'Разбор сохранён. Другой вариант ответов можно открыть отдельно в каталоге.');
      if(nextKind)void lLaunch(nextKind);
      return;
    }
    L_LEGACY_RESTORE=null;
    if(nextKind&&decision!=='draft')void lLaunch(nextKind);else lRestoreRunner();
  })().catch(async function(error){
    if(!current())return;
    if(apiIsAuthorityFailure(error)||error?.message==='OWNER_CHANGED')await lVoiceOwnerError({code:'OWNER_CHANGED'},owner);
    if(current())show(false,navigator.onLine===false?null:'Не удалось проверить сохранённую сдачу. Повторите проверку.');
  });
}
function lLegacyFinishedAt(legacy,receipts){
  return legacy.finishedAt||legacy.review?.finishedAt||Math.max(legacy.evidence[0].startedAt,
    ...receipts.map(function(receipt){return Date.parse(receipt?.recordedAt)||0}));
}
function lRetryLegacy(){return L_LEGACY_RESTORE?.retry()}
function lResolveLegacy(submitted){return L_LEGACY_RESTORE?.resolve?.(submitted)}
function lShowRunner(snapshot,sets,archived=false){
  var owner=currentOwnerBinding(),answers=snapshot.answers,plays=snapshot.plays,{exam,m,tf,iq}=sets;
  lClockStatus();
  if(LE?.iv)clearInterval(LE.iv);LM=null;LT=null;LI=null;LE=null;L_OWNER=owner;
  var session={authority:owner,viewGeneration:L_VIEW_GENERATION,kind:snapshot.kind,archived:archived,finishedAt:snapshot.finishedAt,
    help:JSON.parse(JSON.stringify(snapshot.help)),evidence:JSON.parse(JSON.stringify(snapshot.evidence)),
    ...(snapshot.adaptiveBinding?{adaptiveBinding:snapshot.adaptiveBinding}:{})};
  if(exam){lSetSlow(false);LE={...session,m:m,tf:tf,iq:iq,stage:snapshot.stage,selM:answers[0].slice(),selT:answers[1].slice(),selI:answers[2].slice(),
    plays:plays.slice(),t0:Date.now()-snapshot.elapsedMs,pausedAt:null,elapsedMs:snapshot.elapsedMs,finished:snapshot.phase==='result'};
    if(LE.finished)lExamFinish(true);else lExamResume();
  }else{session={...session,set:m||tf||iq,sel:answers[0].slice(),done:snapshot.phase==='result'};LPLAYS=plays[0];
    if(m){LM=session;if(session.done){session.score=listeningModule.scoreSelections(session.sel,m.a);session.maxScore=lMatchingMax(m);session.extra=m.st.findIndex(function(_,index){return!m.a.includes(index)})}lMtRender(null,true)}
    else if(tf){LT=session;if(session.done)session.score=listeningModule.scoreSelections(session.sel,tf.st.map(function(item){return item.a}));lTfRender(null,true)}
    else{LI=session;if(session.done){session.score=listeningModule.scoreSelections(session.sel,iq.qs.map(function(item){return item.a}));if(!archived)session.voiceResult=prepareVoiceTutorContextResult({module:'listening',set:iq,selections:session.sel});L_CONTEXT_RESULT=session}lIqRender(null,true);
      if(session.voiceResult)registerVoiceTutorContextResult(session.voiceResult,session.authority,function(){return L_CONTEXT_RESULT===session&&LI===session&&lSessionCurrent(session)&&session.done}).catch(function(error){return lVoiceOwnerError(error,session.authority)})}
  }
}
function lReviewConflicts(snapshot){
  var draft=S?.listeningRunner;
  if(snapshot===lExactLegacyReview({revision:L_REVISION,runner:draft}))return false;
  return draft?.phase==='question'&&lSameOwner(draft.owner,snapshot.owner)&&Array.isArray(draft.sets)
    &&snapshot.sets.some(function(set){return draft.sets.some(function(active){return active?.id===set.id&&active.revision===set.revision})});
}
function lOpenReview(id){
  var owner=currentOwnerBinding();
  if(typeof id!=='string'||!lRequestCurrent(L_VIEW_GENERATION,owner))return false;
  return lWithWorkflow(function(work){
    lAdopt(work.record);
    var snapshot=lSavedReview(id,owner);
    var sets=lDecodeRunner(snapshot);
    if(!sets||snapshot.phase!=='result'||lReviewConflicts(snapshot))return false;
    if(L_LEGACY_RESTORE?.retry===lRestoreRunner)L_LEGACY_RESTORE.browsing=true;
    lStopListening();L_CONTEXT_RESULT=null;lShowRunner(snapshot,sets,true);lNetworkState();
    return true;
  });
}
function lReviewHistoryMarkup(){
  var items=lReviewHistory().map(function(snapshot){
    if(snapshot?.phase!=='result')return '';
    var sets=lDecodeRunner(snapshot);if(!sets)return '';
    var labels={exam:'Полный раздел 1–9',matching:'Задание 1 · соответствия',true_false:'Задание 2 · верно, неверно, не сказано',interview:'Задания 3–9 · интервью'};
    var title=labels[snapshot.kind],answers=snapshot.answers;
    var parts=[sets.m?.a,sets.tf?.st.map(function(item){return item.a}),sets.iq?.qs.map(function(item){return item.a})].filter(Boolean);
    var score=parts.reduce(function(total,part,partIndex){return total+listeningModule.scoreSelections(answers[partIndex],part)},0);
    var maximum=(sets.m?lMatchingMax(sets.m):0)+(sets.tf?.st.length||0)+(sets.iq?.qs.length||0);
    var date=Number.isFinite(snapshot.finishedAt)?new Date(snapshot.finishedAt).toLocaleString('ru-RU',{dateStyle:'short',timeStyle:'short'}):'';
    var unavailable=lReviewConflicts(snapshot);
    return '<li><button type="button" class="listening-card listening-launch" data-listening-review="'+lSnapshotId(snapshot)+'" onclick="lOpenReview(this.dataset.listeningReview)"'
      +' aria-label="'+rEsc('Открыть разбор: '+title+(date?', '+date:'')+', '+score+' из '+maximum)+'"'+(unavailable?' disabled':'')
      +'><span><strong>'+rEsc(title)+'</strong>'+(unavailable?'<small>Доступен после завершения текущей работы</small>':date?'<small>'+rEsc(date)+'</small>':'')
      +'</span><b>'+score+' из '+maximum+'</b></button></li>';
  }).filter(Boolean);
  return items.length?'<section class="listening-history" aria-labelledby="listening-history-title"><h2 id="listening-history-title">История аудирования</h2>'
    +'<ul class="listening-launch-grid">'+items.join('')+'</ul></section>':'';
}
function lDisputedDraftsMarkup(drafts=[]){
  var labels={exam:'Полный раздел 1–9',matching:'Задание 1 · соответствия',true_false:'Задание 2 · верно, неверно, не сказано',interview:'Задания 3–9 · интервью'};
  var items=drafts.filter(function(item){return lDecodeRunner(item.runner)}).map(function({runner}){
    return '<li><button type="button" class="listening-card listening-launch" data-listening-dispute="'+lSnapshotId(runner)+'"'
      +' onclick="lOpenDisputedDraft(this.dataset.listeningDispute)"><span><strong>Посмотреть сохранённые ответы</strong>'
      +'<small>'+labels[runner.kind]+'</small></span></button></li>';
  }).join('');
  return items?'<section class="listening-history" aria-labelledby="listening-disputes-title">'
    +'<h2 id="listening-disputes-title">Ответы из другой версии попытки</h2><ul class="listening-launch-grid">'+items+'</ul></section>':'';
}
function lOpenDisputedDraft(id){
  var owner=currentOwnerBinding();
  if(typeof id!=='string'||!lRequestCurrent(L_VIEW_GENERATION,owner))return false;
  return lWithWorkflow(function(work){
    var dispute=work.record.disputedDrafts?.find(function(item){return lSnapshotId(item.runner)===id});
    if(!dispute&&lSnapshotId(work.record.runner)===id)dispute=lUnverifiedDispute(work.record);
    var sets=lDecodeRunner(dispute?.runner);
    if(!sets)return false;
    var {m,tf,iq,exam}=sets;
    var labels=['Верно','Неверно','Не сказано'];
    var groups=[m?.sp.map(function(_speaker,index){return {question:'Говорящий '+lSpeakerLabel(index),options:m.st}}),
      tf?.st.map(function(item){return {question:item.t,options:labels}}),
      iq?.qs.map(function(item){return {question:item.q,options:item.o}})].filter(Boolean);
    var selections=groups.map(function(group,part){
      return group.map(function(item,index){
        var choice=dispute.runner.answers[part][index];
        return '<article class="listening-card listening-question"><h3>'+rEsc(item.question)+'</h3>'
          +'<p>'+rEsc(choice===null?'Ответ не выбран':item.options[choice])+'</p></article>';
      }).join('');
    }).join('');
    var results=dispute.receipts.map(function(receipt,index){
      return receipt&&!receipt.localOnly?(exam?'Часть '+(index+1)+' · ':'')+receipt.score+' из '+receipt.maxScore:'';
    }).filter(Boolean).join(' · ');
    if(L_LEGACY_RESTORE?.retry===lRestoreRunner)L_LEGACY_RESTORE.browsing=true;
    lStopListening();L_CONTEXT_RESULT=null;
    var note=results?'Подтверждённый сервером результат — '+rEsc(results)+'. '
      :dispute.receipts.length?'Разбор этой работы доступен в истории. ':'Серверную сдачу можно проверить после подключения. ';
    lArea().innerHTML='<section class="listening-view"><section class="listening-card"><h2 class="learning-view-title">Сохранённые ответы</h2>'
      +'<p>'+note+'Ниже сохранены ответы из другой версии попытки.</p></section>'
      +selections+'</section>';
    setTxt('l_today','Сохранённые ответы');lSetDock(lReviewDock());lFocusViewHeading();
    return true;
  });
}
function lUnverifiedDispute(record){
  return lArchivedAnswersDiffer(record?.runner,lExactLegacyReview(record))?{runner:record.runner,receipts:[]}:null;
}
function lReviewDock(){
  return '<div class="listening-dock-actions">'+lPrimary('lHub()','К каталогу',false)+'</div>';
}
function lCompleteHistory(progress,session,score,maxScore,attemptedAt){
  progress.listeningPilotHistory=listeningModule.recordCatalogAttempt(progress.listeningPilotHistory,session.set,
    {score:score,maxScore:maxScore,attemptedAt:attemptedAt,transcriptExposed:true,help:session.help});
}
function lStopListening(){
  var session=LE||LM||LT||LI;
  if(session){session.playToken=null;session.playPending=null;session.cancelPlayStart?.()}
  lStop();
}
async function lStartPlayback(session,set,lines,stage=null){
  if(!lSessionCurrent(session)||session.finished||session.done||session.playPending)return false;
  if(stage!==null&&session.plays[stage]>=2){toast('На ЕГЭ запись звучит только дважды');return false}
  var pending={},started=false;
  session.playPending=pending;session.playToken=pending;
  function current(){return session.playToken===pending&&lSessionCurrent(session)&&!session.done&&!session.finished
    &&(stage===null?[LM,LT,LI].includes(session):LE===session&&session.stage===stage)}
  function sameAttempt(runner){return runner?.phase==='question'&&lSnapshotId(runner)===lSessionId(session)}
  function sameStage(runner){return sameAttempt(runner)&&(stage===null||runner.stage===stage)}
  function savePlayback(work,charge,assistance){
    var runner=work.record.runner;
    if(!sameStage(runner)||!current())return false;
    var index=stage??0;
    if(charge){
      if(stage!==null&&!listeningModule.registerPlay(runner.plays,stage,2))return false;
      if(stage===null)runner.plays[0]++;
    }
    var help=stage===null?runner.help:runner.help[['matching','true_false','interview'][stage]];
    var evidence=stage===null?runner.evidence:(stage===0?runner.evidence.gist:runner.evidence.detail);
    if(assistance){
      if(!charge&&help.synthFallback&&(assistance!=='assisted-slow'||help.slowPlayback))return true;
      if(assistance==='assisted-slow')help.slowPlayback=true;
      help.synthFallback=true;
    }
    if(stage===null){
      help.additionalPlaybacks=Math.max(help.additionalPlaybacks,runner.plays[index]-2);
      evidence.hintsUsed=Math.max(0,runner.plays[index]-2);
    }
    if(help.slowPlayback||help.synthFallback||evidence.hintsUsed)evidence.helpUsed=true;
    if(stage!==null&&LE===session)runner.elapsedMs=Math.max(runner.elapsedMs,lExamElapsed(session));
    if(!lCommit(work,runner))return false;
    var active=stage===null?(LM||LT||LI):LE;
    if(lSessionId(active)===lSessionId(session)){
      active.help=runner.help;active.evidence=runner.evidence;
      if(stage===null){LPLAYS=runner.plays[0];lPlaysUi()}
      else{active.plays=runner.plays;lExamPlaysUi(active)}
    }
    return true;
  }
  var locks=window.navigator?.locks,owner=session.authority;
  try{
    // Serialize only media startup. The owner workflow lock stays available while MP3 buffers.
    return await locks?.request('easyboost-listening-start:'+encodeURIComponent(owner.username)+':'+owner.generation,
      {ifAvailable:true},async function(lock){
        if(!lock||!current())return false;
        var ready=await lWithWorkflow(function(work){
          return current()&&sameStage(work.record.runner)&&(stage===null||work.record.runner.plays[stage]<2);
        });
        if(!ready||!current())return false;
        if(stage!==null)lSetSlow(false);
        return new Promise(function(resolve){
          var deadline=setTimeout(function(){if(current())lStopListening();else settle(false)},15000);
          function settle(value){clearTimeout(deadline);if(session.cancelPlayStart===cancel)session.cancelPlayStart=null;resolve(value)}
          function cancel(){settle(false)}
          session.cancelPlayStart=cancel;
          function afterPlaybackSaved(saved,charge){
            if(!saved&&current()){lStopListening();lRestoreRunner();lNetworkState('error',L_STORE_ERROR)}
            if(charge)settle(saved);
            return saved;
          }
          function authorizePlayback(assistance){
            if(!current())return false;
            var latest=lRead(owner);
            if(latest?.revision!==L_REVISION||!sameStage(latest.runner)){lStopListening();return false}
            var charge=!started;
            if(!charge&&!assistance)return true;
            started=true;
            return Promise.resolve(lWithWorkflow(function(work){return savePlayback(work,charge,assistance)},
              {hidden:true})).then(function(saved){return afterPlaybackSaved(saved,charge)});
          }
          function startNativeAssistance(assistance,speak){
            return lWithWorkflow(function(work){
              if(!current()||!sameStage(work.record.runner))return false;
              return speak(function(){
                var charge=!started;
                started=true;
                return afterPlaybackSaved(savePlayback(work,charge,assistance),charge);
              });
            },{hidden:true});
          }
          Promise.resolve(lPlayListeningSet(set,lines,undefined,{isCurrent:current,waitForStart:true,
            authorizeAssistance:authorizePlayback,startNativeAssistance:startNativeAssistance,
            onStarted:function(){return authorizePlayback()}
          })).then(function(){if(!started)settle(false)},function(){if(!started)settle(false)});
        });
      })===true;
  }catch(_){if(current())lStopListening();return false}
  finally{if(session.playPending===pending)session.playPending=null}
}
function lPlay(lines){var session=LM||LT||LI;return session?lStartPlayback(session,session.set,lines):false}
function lPlaysUi(){var el=document.getElementById('l_plays');if(!el)return;
  el.textContent=LPLAYS<=2?('прослушиваний: '+LPLAYS+' из 2'):(LPLAYS+'-е — на ЕГЭ так нельзя!');
  el.dataset.state=LPLAYS<=2?'within-limit':'assisted'}
function lCtl(fn){
  return '<section class="listening-audio" data-audio-state="stopped" data-audio-source="unknown" aria-label="Проигрыватель записи">'
    +'<button id="l_playbtn" class="aisy-button aisy-button--secondary listening-audio__play" type="button" onclick="'+fn+'"><span id="l_playtx">Слушать</span><span id="l_playic">'+L_PLAYSVG+'</span></button>'
    +'<button type="button" class="aisy-button aisy-button--secondary listening-audio__stop" aria-label="Остановить воспроизведение" onclick="lStopListening()">■</button>'
    +'<button id="l_pausebtn" type="button" class="aisy-button aisy-button--secondary listening-audio__pause" aria-label="Приостановить воспроизведение" aria-pressed="false" disabled onclick="lTogglePause(this)">Ⅱ</button>'
    +'<button type="button" class="aisy-button aisy-button--secondary listening-audio__slow '+(LSLOW?'is-selected':'')+'" aria-pressed="'+String(LSLOW)+'" onclick="lToggleSlow(this)">0.7×</button>'
    +'<span id="l_plays" class="listening-audio__plays" data-state="within-limit">прослушиваний: 0 из 2</span>'
    +'<span id="l_audio_status" class="listening-audio__status" role="status" aria-live="polite">Остановлено</span>'
    +'<span id="l_audio_source" class="listening-audio__source">Источник определится при запуске. Готовая запись сохраняется после первого успешного использования.</span></section>'}
function lTranscript(lines,evs){
  return '<section class="listening-card listening-transcript"><h2 class="listening-kicker">Транскрипт · нажми слово для перевода</h2>'
    +lines.map(function(ln){
      var hl=(evs||[]).some(function(ev){return ev&&ln.t.indexOf(ev.replace(/^…/,'').replace(/…$/,'').replace(/\.$/,'').slice(0,25))>=0});
      return '<p class="listening-transcript__line '+(hl?'is-evidence':'')+'"><b aria-hidden="true">—</b> '+rWordsHtml(ln.t)+'</p>'}).join('')+'</section>'}
function lLoadMatchingCatalog(){
  if(L_MATCHING_CATALOG_LOAD)return L_MATCHING_CATALOG_LOAD;
  L_MATCHING_CATALOG_LOAD=loadMatchingCatalog(function(){return import('../listening-pilot-v1.js')})
    .then(lSetMatchingCatalog,function(error){L_MATCHING_CATALOG_LOAD=null;throw error});
  return L_MATCHING_CATALOG_LOAD}
function lSetMatchingCatalog(sets){
  L_MATCHING_CATALOG=sets.map(function(set){return set.st?set:matchingSetForLegacyScreen(set)});
  L_MATCHING_CATALOG_READY=true;
  return L_MATCHING_CATALOG}
function lLoadTrueFalseCatalog(){
  if(L_TRUE_FALSE_CATALOG_LOAD)return L_TRUE_FALSE_CATALOG_LOAD;
  L_TRUE_FALSE_CATALOG_LOAD=loadTrueFalseCatalog(function(){return import('../listening-pilot-v1.js')})
    .then(lSetTrueFalseCatalog,function(error){L_TRUE_FALSE_CATALOG_LOAD=null;throw error});
  return L_TRUE_FALSE_CATALOG_LOAD}
function lSetTrueFalseCatalog(sets){
  L_TRUE_FALSE_CATALOG=sets.map(function(set){return set.st?set:trueFalseSetForLegacyScreen(set)});
  L_TRUE_FALSE_CATALOG_READY=true;
  return L_TRUE_FALSE_CATALOG}
function lLoadInterviewCatalog(){
  if(L_INTERVIEW_CATALOG_LOAD)return L_INTERVIEW_CATALOG_LOAD;
  L_INTERVIEW_CATALOG_LOAD=loadInterviewCatalog(function(){return import('../listening-pilot-v1.js')})
    .then(lSetInterviewCatalog,function(error){L_INTERVIEW_CATALOG_LOAD=null;throw error});
  return L_INTERVIEW_CATALOG_LOAD}
function lSetInterviewCatalog(sets){
  L_INTERVIEW_CATALOG=sets.map(function(set){return set.qs?set:interviewSetForLegacyScreen(set)});
  L_INTERVIEW_CATALOG_READY=true;
  return L_INTERVIEW_CATALOG}
function lStatus(kind,title,copy){return '<section class="listening-view"><section class="listening-status listening-status--'+kind+'" role="'+(kind==='error'?'alert':'status')+'" aria-live="polite">'
  +lIllustration(kind==='loading'?'thinking':'recovery','small','aisy-learning-state-art')
  +(kind==='loading'?'<span class="listening-spinner" aria-hidden="true"></span>':'')+'<h2>'+rEsc(title)+'</h2><p>'+rEsc(copy)+'</p></section></section>'}
function initListening(){if(!S)return;var request=++L_VIEW_GENERATION,authority=currentOwnerBinding();
  void prepareLearningActivityRecording().catch(function(){});lSetDock();
  if(!authority){lNetworkState('error','Активный владелец сессии не подтверждён.');lArea().innerHTML=lStatus('error','Нужна подтверждённая сессия','Аудирование не начнётся без активного аккаунта.');return}
  lSync();lProgress(0,1,'Загрузка каталогов аудирования');
  lNetworkState(navigator.onLine===false?'offline':'loading',navigator.onLine===false?'Нет сети. Ищем сохранённые каталоги аудирования в кэше устройства.':'Проверяем каталоги и доступность записей.');
  lArea().innerHTML=lStatus('loading','Загружаем аудирование','Проверяем три канонических каталога и доступные записи.');
  Promise.all([lLoadMatchingCatalog(),lLoadTrueFalseCatalog(),lLoadInterviewCatalog()]).then(function(){
    if(!lRequestCurrent(request,authority))return;
    if(navigator.onLine===false)lNetworkState('cache-ready','Офлайн: каталоги доступны из кэша. Готовая запись работает офлайн только после первого успешного воспроизведения; иначе будет явно отмечена синтезированная помощь.');else lNetworkState();
    if(!lRestoreRunner())lHub()
  }).catch(function(){if(!lRequestCurrent(request,authority))return;
    lNetworkState(navigator.onLine===false?'cache-required':'error',navigator.onLine===false?'Каталоги ещё не сохранены на этом устройстве: для первого открытия подключитесь к сети.':'Каталоги не загрузились. Повторите запрос.');
    lArea().innerHTML=lStatus('error','Каталог аудирования недоступен',navigator.onLine===false?'Для первого открытия нужен уже сохранённый каталог. Подключитесь к сети и повторите.':'Не удалось проверить каталоги. Прогресс не изменён.');
    lSetDock(lPrimary('initListening()','Повторить загрузку',false));
  })}
function lHub(){var area=lArea(),owner=currentOwnerBinding();if(!area||!owner)return;
  var returningFromLegacyReview=L_LEGACY_RESTORE?.browsing;
  L_LEGACY_RESTORE=null;
  var current=lRead(owner);
  if(current?.revision===L_REVISION&&lExamPause()===true)current=lRead(owner);
  lStopListening();if(LE?.iv)clearInterval(LE.iv);
  lAdopt(current);LE=null;L_OWNER=owner;L_REPLACEMENT=null;
  LM=null;LT=null;LI=null;L_CONTEXT_RESULT=null;
  var savedReviews=window.EasyBoostStore.loadLocal?.(owner.username,owner.generation)?.listeningReviewHistory;
  if(Array.isArray(savedReviews))S.listeningReviewHistory=savedReviews;
  var snapshot=S.listeningRunner,valid=lDecodeRunner(snapshot),savedRunner=valid?snapshot:null;
  var legacyReview=valid&&lExactLegacyReview(current),unverified=legacyReview&&lUnverifiedDispute(current);
  var archived=!savedRunner||lArchive(savedRunner);
  lTimerSemantics(false);if(navigator.onLine===false)lNetworkState('cache-ready','Офлайн: сохранённые каталоги доступны; запись доступна без сети только после первого успешного воспроизведения.');else lNetworkState();
  var r=lSt(),examMax=lExamMaxScore(),le=S.lisExam||{};
  var listeningSummary=listeningModule.summary(r);lProgress(listeningSummary.correct,listeningSummary.total||1,'Точность аудирования');
  function acc(x){return x.tot?Math.round(x.ok/x.tot*100)+'%':'—'}
  function card(fn,title,sub,chip){return '<button type="button" class="listening-card listening-launch" onclick="'+fn+'"><span><strong>'+title+'</strong><small>'+sub+'</small></span><b>'+chip+'</b></button>'}
  area.innerHTML='<section class="listening-view learning-view-enter"><header class="reading-title aisy-learning-intro"><div class="aisy-learning-intro__copy"><h2 class="learning-view-title">Каталог аудирования</h2><p>Три формата ЕГЭ: понимай главное, замечай детали и проверяй свой ответ.</p></div>'+lIllustration('listening','section','aisy-learning-intro__art')+'</header>'
    +'<section class="listening-card listening-exam-card"><h2>Экзамен · задания 1–9</h2><p>'+(le.n?('Лучший результат: '+le.best+' из '+examMax):'Три задания подряд · каждую запись можно включить дважды')+'</p></section>'
    +'<section class="listening-launch-grid">'
    +card('lMt()','Соответствия','задание 1 · кто о чём говорит',acc(r.m))
    +card('lTf()','Верно · Неверно · Не сказано','задание 2 · диалог и утверждения',acc(r.tf))
    +card('lIq()','Интервью','задания 3–9 · вопросы с выбором',acc(r.iq))+'</section>'
    +'<p class="listening-notice">Сначала прочитай вопросы, затем слушай. Готовые MP3 сохраняются после первого успешного воспроизведения; если запись недоступна, источник будет честно помечен как синтезированный.</p>'
    +lReviewHistoryMarkup()+lDisputedDraftsMarkup([...(current?.disputedDrafts||[]),...(unverified?[unverified]:[])])+'</section>';
  lSetDock(legacyReview?lPrimary('lRestoreRunner()','Проверить сохранённую сдачу',false)
    :savedRunner&&savedRunner.phase==='question'
      ?lPrimary('lRestoreRunner()',savedRunner.kind==='exam'?'Продолжить полный раздел':'Продолжить тренировку',false)
        +(savedRunner.kind==='exam'?'':lSecondary('lExam()','Полный раздел 1–9'))
      :lPrimary('lExam()','Полный раздел 1–9',false)+(savedRunner?lSecondary('lRestoreRunner()','Открыть последний разбор'):''));
  setTxt('l_today',savedRunner?.kind==='exam'&&savedRunner.phase==='question'?'Полный раздел приостановлен':'3 тренажёра');
  if(legacyReview&&navigator.onLine===false){
    L_LEGACY_RESTORE={owner:owner,view:L_VIEW_GENERATION,retry:lRestoreRunner};
    lNetworkState('cache-ready','Разбор и сохранённые ответы доступны. Проверим серверный результат после подключения.');
  }
  if(!archived)lNetworkState('error',L_REVIEW_ERROR);
  else if(L_RESTORE_NOTICE){lNetworkState('discarded',L_RESTORE_NOTICE);L_RESTORE_NOTICE=''}
  lFlushEvidence();lFocusViewHeading();lGen();
  if(legacyReview&&returningFromLegacyReview&&navigator.onLine!==false)lRestoreRunner(current);
}
function lRenderQuestions(area,markup,preserve){
  if(preserve){
    var existing=area.querySelectorAll('[role="radiogroup"]');
    var template=document.createElement('template');template.innerHTML=markup;
    var next=template.content.querySelectorAll('[role="radiogroup"]');
    if(existing.length&&existing.length===next.length
      &&Array.from(existing).every(function(group,index){return group.children.length===next[index].children.length})){
      // Keep focus and in-flight keyboard activation on the same radio and do not touch the player.
      existing.forEach(function(group,index){
        Array.from(group.children).forEach(function(button,choice){
          var rendered=next[index].children[choice];
          for(var name of ['aria-checked','tabindex','class']){
            var value=rendered.getAttribute(name);
            if(button.getAttribute(name)!==value)button.setAttribute(name,value);
          }
          if(button.innerHTML!==rendered.innerHTML)button.innerHTML=rendered.innerHTML;
        });
      });
      return true;
    }
    lStopListening();
  }
  area.innerHTML=markup;
  return false;
}
function lHasAnswersOrListening(snapshot){
  return snapshot?.phase==='question'&&(snapshot.answers.some(function(group){return group.some(function(answer){return answer!==null})})
    ||snapshot.plays.some(function(value){return value>0}));
}
function lAdaptiveBinding(binding){
  if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu.test(binding?.sessionId||'')
    ||!/^asb_[0-9a-f]{16}_[0-9]{2}$/u.test(binding?.blockId||'')
    ||!Number.isSafeInteger(binding.expectedRevision)||binding.expectedRevision<0)return null;
  const {sessionId,blockId,expectedRevision}=binding;
  return {sessionId,blockId,expectedRevision};
}
function lSameAdaptiveBlock(left,right){
  return Boolean(left&&right&&left.sessionId===right.sessionId&&left.blockId===right.blockId);
}
function lReplacement(kind,revision,adaptiveBinding){
  L_REPLACEMENT={kind:kind,revision:revision,adaptiveBinding};
  lArea().innerHTML='<section class="listening-view"><section class="listening-card" aria-labelledby="listening-replace-title">'
    +'<h2 id="listening-replace-title" class="learning-view-title">Заменить незавершённую попытку?</h2>'
    +'<p>При замене ответы и прослушивания текущей попытки будут сброшены.</p></section></section>';
  lSetDock('<div class="listening-dock-actions">'+lSecondary('lHub()','Отмена')
    +lPrimary('lConfirmReplacement()','Заменить',false)+'</div>');lFocusViewHeading();
}
async function lConfirmReplacement(){
  var replacement=L_REPLACEMENT;if(!replacement)return false;
  if(!replacement.adaptiveBinding)return lLaunch(replacement.kind,replacement.revision);
  try{
    const owner=currentOwnerBinding(),request=L_VIEW_GENERATION;
    const runtime=await prepareLearningActivityRecording();
    const canCommit=()=>{
      const active=runtime.adaptiveRuntimeSnapshot().active;
      return L_REPLACEMENT===replacement&&lRequestCurrent(request,owner)
        &&lSameAdaptiveBlock(active,replacement.adaptiveBinding)
        &&active.expectedRevision===replacement.adaptiveBinding.expectedRevision;
    };
    return canCommit()?lLaunch(replacement.kind,replacement.revision,replacement.adaptiveBinding,canCommit):false;
  }catch(_){return false}
}
function lLaunch(kind,confirmedRevision,adaptiveBinding=null,canCommit){
  return lWithWorkflow(function(work){
    var draft=work.record.runner,valid=lDecodeRunner(draft);
    if(valid&&draft.kind===kind&&lSameAdaptiveBlock(draft.adaptiveBinding,adaptiveBinding)){
      if(draft.phase==='question'&&draft.adaptiveBinding.expectedRevision!==adaptiveBinding.expectedRevision
        &&!lCommit(work,{...draft,adaptiveBinding:adaptiveBinding}))return false;
      return lRestoreRunner(work.record);
    }
    var legacy=valid&&lLegacyCompletion(work.record,valid);
    if(lNeedsLegacyRecovery(legacy)){lRecoverLegacy(work.record,legacy,kind);return false}
    lStopListening();
    if(valid&&draft.phase==='question'&&(draft.adaptiveBinding||lHasAnswersOrListening(draft))&&confirmedRevision===undefined){
      lReplacement(kind,work.record.revision,adaptiveBinding);return false;
    }
    if(valid&&!lArchive(draft)){lNetworkState('error',L_REVIEW_ERROR);return false}
    var progress=lProgressState(work.record),startedAt=Date.now(),session={kind:kind,authority:work.owner,viewGeneration:L_VIEW_GENERATION};
    var m,tf,iq,set;
    if(kind==='exam'){
      m=lShufM(lSelectCatalogSet(lMatchingPool(),'matching',progress));
      tf=lSelectCatalogSet(lTrueFalsePool(),'true_false',progress);iq=lSelectCatalogSet(lInterviewPool(),'interview',progress);
      session={...session,m:m,tf:tf,iq:iq,stage:0,selM:m.a.map(function(){return null}),selT:tf.st.map(function(){return null}),
        selI:iq.qs.map(function(){return null}),plays:[0,0,0],t0:startedAt,
        help:{matching:lHelp(),true_false:lHelp(),interview:lHelp()},
        evidence:{gist:lAttemptEvidence('matching',m,startedAt,progress.listeningPilotHistory),
          detail:createLearningActivityEvidence({module:'listening',activityId:listeningModule.activityId('detail'),
            mode:'listening_exam',source:listeningModule.sourceOf(tf,iq),startedAt:startedAt})}};
      session.evidence.gist.mode='listening_exam';
      session.evidence.detail.helpUsed=listeningModule.catalogAttemptIsAssisted(progress.listeningPilotHistory,tf)
        ||listeningModule.catalogAttemptIsAssisted(progress.listeningPilotHistory,iq);
    }else{
      var pool=kind==='matching'?lMatchingPool():kind==='true_false'?lTrueFalsePool():lInterviewPool();
      set=lSelectCatalogSet(pool,kind,progress);
      if(kind==='matching')set=lShufM(set);
      session={...session,set:set,adaptiveBinding:adaptiveBinding,sel:(set.sp||set.st||set.qs).map(function(){return null}),help:lHelp(),
        evidence:lAttemptEvidence(kind,set,startedAt,progress.listeningPilotHistory)};
      if(kind==='matching')m=set;else if(kind==='true_false')tf=set;else iq=set;
    }
    var snapshot=lSnapshot(session,0);
    if(!snapshot||!lCommit(work,snapshot,progress))return false;
    L_REPLACEMENT=null;L_CONTEXT_RESULT=null;lSetSlow(false);lNetworkState();
    lShowRunner(snapshot,{exam:kind==='exam',m:m,tf:tf,iq:iq});return true;
  },{expected:confirmedRevision,canCommit:canCommit});
}
async function launchListeningPractice(kind,contentRef,options={}){
  if(!['matching','interview'].includes(kind)||contentRef!=='builtin:listening:'+kind+':v1')return false;
  const adaptiveBinding=lAdaptiveBinding(options.adaptiveBinding);
  const owner=currentOwnerBinding(),request=L_VIEW_GENERATION;
  const canCommit=()=>lRequestCurrent(request,owner)
    &&(typeof options.authorityCurrent!=='function'||options.authorityCurrent()===true);
  if(!adaptiveBinding||!canCommit())return false;
  if(!L_MATCHING_CATALOG_READY||!L_TRUE_FALSE_CATALOG_READY||!L_INTERVIEW_CATALOG_READY){
    try{await Promise.all([lLoadMatchingCatalog(),lLoadTrueFalseCatalog(),lLoadInterviewCatalog()])}catch(_){return false}
  }
  return canCommit()?lLaunch(kind,undefined,adaptiveBinding,canCommit):false;
}
function lShufM(set){var shuffled=listeningModule.shuffleMatching(set);return{...shuffled,order:shuffled.st.map(function(statement){return set.st.indexOf(statement)})}}
function lSpeakerLabel(index){return String.fromCharCode(65+index)}
function lInterviewNumber(index){return index+3}
function lMatchingPool(){
  if(L_MATCHING_CATALOG.length)return listeningModule.pool(L_MATCHING_CATALOG,[]);
  return lPool('m',L_M)}
function lTrueFalsePool(){
  if(L_TRUE_FALSE_CATALOG.length)return listeningModule.pool(L_TRUE_FALSE_CATALOG,[]);
  return lPool('tf',L_TF)}
function lInterviewPool(){
  if(L_INTERVIEW_CATALOG.length)return listeningModule.pool(L_INTERVIEW_CATALOG,[]);
  return lPool('iq',L_IN)}
function lMatchingMax(set){return Math.max(1,Number(set&&set.maxScore)||((set&&set.a&&set.a.length)||1))}
function lExamMaxScore(){
  var m=lMatchingPool()[0],tf=lTrueFalsePool()[0],iq=lInterviewPool()[0];
  return lMatchingMax(m)+(tf&&tf.st?tf.st.length:0)+(iq&&iq.qs?iq.qs.length:0)}
function lPick(session,answers,index,value,optionCount,render,unique=false,focus){
  if(!lSessionCurrent(session)||session.done||session.finished||!Number.isInteger(index)||index<0||index>=answers.length
    ||!Number.isInteger(value)||value<0||!Number.isInteger(optionCount)||value>=optionCount)return false;
  return lWithWorkflow(function(work){
    if(![LM,LT,LI,LE].includes(session)||lSnapshotId(work.record.runner)!==lSessionId(session)
      ||work.record.runner.phase!=='question'
      ||(session===LE&&[session.selM,session.selT,session.selI][session.stage]!==answers))return false;
    var previous=answers.slice();
    if(unique)answers.splice(0,answers.length,...listeningModule.selectUnique(answers,index,value));
    else answers[index]=value;
    if(!lPersistRunner(session,work)){answers.splice(0,answers.length,...previous);return false}
    if(focus)session.focus=focus;
    render();return true;
  });
}
function lFinishTraining(session){
  if(!lSessionCurrent(session)||session.done||!session.sel.every(function(value){return value!==null}))return false;
  lStopListening();
  return lCompletionLock(session,[session.evidence],function(work,[delivery]){
    if(![LM,LT,LI].includes(session)||lSnapshotId(work.record.runner)!==lSessionId(session)
      ||work.record.runner.phase!=='question')return false;
    lStopListening();
    var set=session.set,kind=session.kind,matching=kind==='matching',dialog=kind==='true_false';
    var key=matching?'m':dialog?'tf':'iq',questions=dialog?set.st:set.qs;
    var correct=matching?set.a:questions.map(function(item){return item.a});
    var score=listeningModule.scoreSelections(session.sel,correct),max=matching?lMatchingMax(set):correct.length;
    var progress=lProgressState(work.record),end=Date.now();
    progress.lis[key].tot+=correct.length;progress.lis[key].ok+=score;progress.lis.done++;
    lCompleteHistory(progress,session,score,max,end);
    var receipt=lEvidenceEntry(session.evidence,{score:score,maxScore:max,durationMs:Math.max(0,end-session.evidence.startedAt)},work.owner,delivery);
    var snapshot=lSnapshot({...session,done:true,finishedAt:end});
    if(!lCommit(work,snapshot,progress,[...work.record.pending,receipt]))return false;
    lSync();lShowRunner(snapshot,{exam:false,m:matching?set:null,tf:dialog?set:null,iq:!matching&&!dialog?set:null});
    if(!lArchive(snapshot))lNetworkState('error',L_REVIEW_ERROR);else lNetworkState();
    lFlushEvidence();lGen();return true;
  });
}
/* ---- задание 1: соответствия ---- */
function lMt(){return lLaunch('matching')}
function lMtLines(){return LM.set.sp.map(function(sp,i){return {s:i%2,t:'Speaker '+lSpeakerLabel(i)+'. '+sp.t}})}
function lMtRender(focusSpeaker,animate){var area=lArea();if(!area||!lSessionCurrent(LM))return;var set=LM.set;
  var h='<section class="listening-view'+(animate?' learning-view-enter':'')+'"><header class="reading-title"><p class="listening-kicker">Задание 1 · соответствия</p><h2 class="learning-view-title">Кто о чём говорит</h2><p>Сначала прочитай утверждения. Одно утверждение лишнее.</p></header>'
    +'<section class="listening-card listening-statements"><h2>Утверждения</h2><ol>'+set.st.map(function(x){return '<li>'+rEsc(x)+'</li>'}).join('')+'</ol>'+(LM.archived?'':lCtl('lPlay(lMtLines())'))+'</section>';
  set.sp.forEach(function(_,si){var L=lSpeakerLabel(si),answer=LM.done?set.a[si]:null,correct=LM.done&&LM.sel[si]===answer;
    h+='<section class="listening-card listening-question '+(LM.done?(correct?'is-correct':'is-incorrect'):'')+'"><h2>Говорящий '+L+'</h2><div class="listening-choice-list listening-choice-list--compact" id="lmt_row_'+si+'" role="radiogroup" aria-label="Ответ для говорящего '+L+'">'
      +set.st.map(function(_,ti){var on=LM.sel[si]===ti;return '<button type="button" role="radio" aria-label="Говорящий '+L+', утверждение '+(ti+1)+'" aria-checked="'+String(on)+'"'+lRadioAttrs(on,ti,LM.sel[si]!==null)+' class="aisy-choice listening-choice '+(on?'is-selected':'')+'" onclick="lMtPick('+si+','+ti+')"'+(LM.done?' disabled':'')+'>'+(ti+1)+(on?'<small>Выбрано</small>':'')+'</button>'}).join('')
      +'</div><div id="lmt_res_'+si+'">'+(LM.done?'<p class="listening-answer-state"><strong>'+(correct?'Верно':'Ошибка')+'.</strong> Правильный ответ: '+(answer+1)+'. '+rEsc(set.st[answer])+'</p><p>'+rEsc(set.k[si])+'</p>':'')+'</div></section>'});
  if(LM.done)h+='<section class="listening-card listening-result aisy-learning-feedback-head" role="status">'+lIllustration('explain')+'<h2>'+LM.score+' из '+LM.maxScore+'</h2><p>Лишнее утверждение: '+(LM.extra+1)+'. '+rEsc(set.st[LM.extra])+'</p></section>'+lTranscript(lMtLines(),[]);
  var stable=lRenderQuestions(area,h+'</section>',Number.isInteger(focusSpeaker));lPlaysUi();var selected=LM.sel.filter(function(x){return x!==null}).length;
  setTxt('l_today',LM.done?'Разбор готов':selected+' / '+set.sp.length+' выбрано');lProgress(LM.done?LM.score:selected,LM.done?LM.maxScore:set.sp.length,LM.done?'Результат задания 1':'Ответы задания 1');
  lSetDock(LM.archived?lReviewDock():'<div class="listening-dock-actions">'+lSecondary('lHub()','К каталогу')+(LM.done?(LM.adaptiveBinding?'':lPrimary('lMtNext()','Следующий комплект',false)):lPrimary('lMtCheck()','Проверить ответы',!LM.sel.every(function(x){return x!==null})))+'</div>');
  if(Number.isInteger(focusSpeaker)&&!stable)queueMicrotask(function(){document.querySelector('#lmt_row_'+focusSpeaker+' [aria-checked="true"]')?.focus()});else if(animate)lFocusViewHeading()}
function lMtPick(si,ti){return LM&&lPick(LM,LM.sel,si,ti,LM.set.st.length,function(){lMtRender(si)},true)}
function lMtNext(){return lSessionCurrent(LM)&&LM.done&&!LM.archived&&!LM.adaptiveBinding?lMt():false}
function lMtCheck(){return lFinishTraining(LM)}
/* ---- задание 2: True/False/Not stated ---- */
function lTf(){return lLaunch('true_false')}
function lTfRender(focusIndex,animate){var area=lArea();if(!area||!lSessionCurrent(LT))return;var set=LT.set,LBL=['Верно','Неверно','Не сказано'];
  var h='<section class="listening-view'+(animate?' learning-view-enter':'')+'"><header class="reading-title"><p class="listening-kicker">Задание 2</p><h2 class="learning-view-title">Верно · Неверно · Не сказано</h2>'
    +(LT.archived?'':'<p>Прочитай утверждения, затем послушай диалог.</p>')+'</header>'
    +(LT.archived?'':'<section class="listening-card">'+lCtl('lPlay(LT.set.d)')+'</section>');
  set.st.forEach(function(x,i){var correct=LT.done&&LT.sel[i]===x.a;
    h+='<section class="listening-card listening-question '+(LT.done?(correct?'is-correct':'is-incorrect'):'')+'"><h2>'+(i+1)+'. '+rEsc(x.t)+'</h2><div class="listening-choice-list" id="ltf_row_'+i+'" role="radiogroup" aria-label="Ответ на утверждение '+(i+1)+'">'
      +LBL.map(function(label,li){var on=LT.sel[i]===li;return '<button type="button" role="radio" aria-checked="'+String(on)+'"'+lRadioAttrs(on,li,LT.sel[i]!==null)+' class="aisy-choice listening-choice '+(on?'is-selected':'')+'" onclick="lTfPick('+i+','+li+')"'+(LT.done?' disabled':'')+'>'+label+(on?'<small>Выбрано</small>':'')+'</button>'}).join('')
      +'</div><div id="ltf_res_'+i+'">'+(LT.done?'<p class="listening-answer-state"><strong>'+(correct?'Верно':'Ошибка')+'.</strong> Правильный ответ: '+LBL[x.a]+'</p><p><strong>В записи:</strong> «'+rEsc(x.ev)+'» — '+rEsc(x.e)+'</p>':'')+'</div></section>'});
  if(LT.done)h+='<section class="listening-card listening-result aisy-learning-feedback-head" role="status">'+lIllustration('explain')+'<h2>'+LT.score+' из '+set.st.length+'</h2><p>Разбор и транскрипт открыты после проверки.</p></section>'+lTranscript(set.d,set.st.map(function(x){return x.ev}));
  var stable=lRenderQuestions(area,h+'</section>',Number.isInteger(focusIndex));lPlaysUi();var selected=LT.sel.filter(function(x){return x!==null}).length;
  setTxt('l_today',LT.done?'Разбор готов':selected+' / '+set.st.length+' отмечено');lProgress(LT.done?LT.score:selected,set.st.length,LT.done?'Результат задания 2':'Ответы задания 2');
  lSetDock(LT.archived?lReviewDock():'<div class="listening-dock-actions">'+lSecondary('lHub()','К каталогу')+(LT.done?lPrimary('lTfNext()','Следующий комплект',false):lPrimary('lTfCheck()','Проверить ответы',!LT.sel.every(function(x){return x!==null})))+'</div>');
  if(Number.isInteger(focusIndex)&&!stable)queueMicrotask(function(){document.querySelector('#ltf_row_'+focusIndex+' [aria-checked="true"]')?.focus()});else if(animate)lFocusViewHeading()}
function lTfPick(i,li){return LT&&lPick(LT,LT.sel,i,li,3,function(){lTfRender(i)})}
function lTfNext(){return lSessionCurrent(LT)&&LT.done&&!LT.archived?lTf():false}
function lTfCheck(){return lFinishTraining(LT)}
/* ---- задания 3-9: интервью ---- */
function lIq(){return lLaunch('interview')}
function lIqRender(focusIndex,animate){var area=lArea();if(!area||!lSessionCurrent(LI))return;var set=LI.set;
  var h='<section class="listening-view'+(animate?' learning-view-enter':'')+'"><header class="reading-title"><p class="listening-kicker">Задания 3–9</p><h2 class="learning-view-title">Интервью</h2>'
    +(LI.archived?'':'<p>Прочитай вопросы, затем послушай интервью и выбери ответы.</p>')+'</header>'
    +(LI.archived?'':'<section class="listening-card">'+lCtl('lPlay(LI.set.d)')+'</section>');
  set.qs.forEach(function(q,i){var correct=LI.done&&LI.sel[i]===q.a,voiceSlot=LI.done&&LI.voiceResult?LI.voiceResult.resultSlot(q,i):'';
    h+='<section class="listening-card listening-question '+(LI.done?(correct?'is-correct':'is-incorrect'):'')+'"><h2>'+lInterviewNumber(i)+'. '+rEsc(q.q)+'</h2><div class="listening-choice-list" id="liq_row_'+i+'" role="radiogroup" aria-label="Ответ на вопрос '+lInterviewNumber(i)+'">'
      +q.o.map(function(option,oi){var on=LI.sel[i]===oi;return '<button type="button" role="radio" aria-checked="'+String(on)+'"'+lRadioAttrs(on,oi,LI.sel[i]!==null)+' class="aisy-choice listening-choice '+(on?'is-selected':'')+'" onclick="lIqPick('+i+','+oi+')"'+(LI.done?' disabled':'')+'>'+rEsc(option)+(on?'<small>Выбрано</small>':'')+'</button>'}).join('')
      +'</div><div id="liq_res_'+i+'">'+(LI.done?'<p class="listening-answer-state"><strong>'+(correct?'Верно':'Ошибка')+'.</strong> Правильный ответ: '+rEsc(q.o[q.a])+'</p><p><strong>В записи:</strong> «'+rEsc(q.ev)+'» — '+rEsc(q.e)+'</p>'+voiceSlot:'')+'</div></section>'});
  if(LI.done)h+='<section class="listening-card listening-result aisy-learning-feedback-head" role="status">'+lIllustration('explain')+'<h2>'+LI.score+' из '+set.qs.length+'</h2>'
    +(LI.archived?'':'<p>Текстовый разбор открыт. Voice Tutor доступен только после проверки и при подтверждённом Premium.</p>')+'</section>'+lTranscript(set.d,set.qs.map(function(q){return q.ev}));
  var stable=lRenderQuestions(area,h+'</section>',Number.isInteger(focusIndex));lPlaysUi();var selected=LI.sel.filter(function(x){return x!==null}).length;
  setTxt('l_today',LI.done?'Разбор готов':selected+' / '+set.qs.length+' отвечено');lProgress(LI.done?LI.score:selected,set.qs.length,LI.done?'Результат заданий 3–9':'Ответы заданий 3–9');
  lSetDock(LI.archived?lReviewDock():'<div class="listening-dock-actions">'+lSecondary('lHub()','К каталогу')+(LI.done?(LI.adaptiveBinding?'':lPrimary('lIqNext()','Следующий комплект',false)):lPrimary('lIqCheck()','Проверить ответы',!LI.sel.every(function(x){return x!==null})))+'</div>');
  if(Number.isInteger(focusIndex)&&!stable)queueMicrotask(function(){document.querySelector('#liq_row_'+focusIndex+' [aria-checked="true"]')?.focus()});else if(animate)lFocusViewHeading()}
function lIqPick(i,oi){return LI&&lPick(LI,LI.sel,i,oi,LI.set.qs[i]?.o.length,function(){lIqRender(i)})}
function lIqNext(){return lSessionCurrent(LI)&&LI.done&&!LI.archived&&!LI.adaptiveBinding?lIq():false}
function lIqCheck(){return lFinishTraining(LI)}
/* ---- экзамен по аудированию: 1 + 2 + 3-9 ---- */
let LE=null;
function lExam(){var area=lArea(),authority=currentOwnerBinding();if(!area||!lRequestCurrent(L_VIEW_GENERATION,authority))return;lStop();
  var st=S.lisExam||{},maxScore=lExamMaxScore();
  lProgress(0,3,'Этапы полного раздела аудирования');
  area.innerHTML='<section class="listening-view"><header class="reading-title aisy-learning-intro"><div class="aisy-learning-intro__copy"><h2 class="learning-view-title">Раздел «Аудирование» целиком</h2><p>Соответствия → верно/неверно/не сказано → интервью. Каждую запись можно включить только дважды, разбор откроется в конце.</p></div>'+lIllustration('listening','section','aisy-learning-intro__art')+'</header><section class="listening-card listening-exam-card"><h2>Максимум '+maxScore+' баллов</h2>'
    +(st.n?'<p>Попыток: '+st.n+' · последний: '+st.last+' из '+maxScore+' · лучший: '+st.best+' из '+maxScore+'</p>':'<p>Одна попытка, три этапа, единый таймер.</p>')+'</section></section>';
  lSetDock('<div class="listening-dock-actions">'+lSecondary('lHub()','К каталогу')+lPrimary('lExamStart()','Начать полный раздел',false)+'</div>');lAnim('win','.32s');lFocusViewHeading()}
function lExamStart(){return lLaunch('exam')}
function lExamRestart(){var previous=L_CONTEXT_RESULT;return previous?.finished&&!previous.archived&&lSessionCurrent(previous)?lExamStart():false}
function lExamElapsed(session,now=Date.now()){
  return Math.max(0,session.elapsedMs||0,(session.pausedAt??now)-session.t0);
}
function lExamClockSaved(session){
  if(!session.clockUnsaved)return;
  session.clockUnsaved=false;lClockStatus('saved','Текущее время сохранено.');
}
function lExamCheckpoint(session,elapsedMs){
  var saved=window.EasyBoostStore.checkpointListeningClock(session.authority,L_REVISION,lSessionId(session),elapsedMs);
  if(!lSessionCurrent(session))return saved;
  if(saved){lExamClockSaved(session);return true}
  var record=lRead(session.authority);
  if(record?.revision===L_REVISION&&lSnapshotId(record.runner)===lSessionId(session)&&record.runner.phase==='question'){
    session.clockUnsaved=true;
    var time=gExamFmt(Math.floor(record.runner.elapsedMs/1000));
    lClockStatus('unsaved','Время пока не сохраняется. После перезапуска восстановится '+time+'. Освободите место, чтобы сохранить текущее время.');
  }
  return false;
}
function lExamClockTick(session){
  if(document.hidden||!lSessionCurrent(session)||session.pausedAt!==null)return;
  var elapsedMs=lExamElapsed(session),seconds=Math.floor(elapsedMs/1000);
  if(session.clockSeconds===seconds&&!session.clockUnsaved)return;
  session.elapsedMs=elapsedMs;session.clockSeconds=seconds;
  lExamCheckpoint(session,elapsedMs);
  setTxt('l_today',gExamFmt(seconds));
}
function lExamPause(){
  var session=LE,revision=L_REVISION;if(!session||session.finished||Number.isFinite(session.pausedAt))return false;
  if(session.iv)clearInterval(session.iv);session.iv=null;session.pausedAt=Date.now();lStopListening();
  session.elapsedMs=lExamElapsed(session);
  if(lExamCheckpoint(session,session.elapsedMs))return true;
  return lWithWorkflow(function(work){
    if(lSnapshotId(work.record.runner)!==lSessionId(session))return false;
    var saved=lPersistRunner(session,work);
    if(saved&&lSessionCurrent(session))lExamClockSaved(session);
    return saved;
  },{hidden:true,expected:revision,quiet:true});
}
function lExamResume(){if(!LE)return false;if(!lRouteCurrent()||!lSameOwner(LE.authority,currentOwnerBinding())||!lSameOwner(L_OWNER,currentOwnerBinding())){LE=null;L_OWNER=null;return false}
  LE.viewGeneration=L_VIEW_GENERATION;
  var now=Date.now();if(Number.isFinite(LE.pausedAt)){LE.t0+=Math.max(0,now-LE.pausedAt);LE.pausedAt=null}
  if(document.hidden)LE.pausedAt=now;
  lTimerSemantics(true);
  LE.clockSeconds=Math.floor(lExamElapsed(LE,now)/1000);
  setTxt('l_today',gExamFmt(LE.clockSeconds));
  if(!LE.iv&&LE.pausedAt===null)LE.iv=setInterval(function(){lExamClockTick(LE)},1000);
  lExamRender(true);return true}
function lExamPlay(){var session=LE;if(!lSessionCurrent(session))return false;
  var stage=session.stage;
  var set=stage===0?session.m:stage===1?session.tf:session.iq;
  var lines=stage===0?set.sp.map(function(sp,i){return{s:i%2,t:'Speaker '+lSpeakerLabel(i)+'. '+sp.t}}):set.d;
  return lStartPlayback(session,set,lines,stage);
}
function lExamPlaysUi(session){
  var el=document.getElementById('lex_plays'),count=session.plays[session.stage];
  if(el){el.textContent='прослушиваний: '+count+' из 2';el.dataset.state=count>=2?'limit':'within-limit'}
}
function lExamCtl(){
  return '<section class="listening-audio" data-audio-state="stopped" data-audio-source="unknown" aria-label="Экзаменационный проигрыватель">'
    +'<button id="l_playbtn" class="aisy-button aisy-button--secondary listening-audio__play" type="button" onclick="lExamPlay()"><span id="l_playtx">Слушать</span><span id="l_playic">'+L_PLAYSVG+'</span></button>'
    +'<button type="button" class="aisy-button aisy-button--secondary listening-audio__stop" aria-label="Остановить воспроизведение" onclick="lStopListening()">■</button>'
    +'<button id="l_pausebtn" type="button" class="aisy-button aisy-button--secondary listening-audio__pause" aria-label="Приостановить воспроизведение" aria-pressed="false" disabled onclick="lTogglePause(this)">Ⅱ</button>'
    +'<span id="lex_plays" class="listening-audio__plays" data-state="'+(LE.plays[LE.stage]>=2?'limit':'within-limit')+'">прослушиваний: '+LE.plays[LE.stage]+' из 2</span>'
    +'<span id="l_audio_status" class="listening-audio__status" role="status" aria-live="polite">Остановлено</span>'
    +'<span id="l_audio_source" class="listening-audio__source">Источник определится при запуске</span></section>'}
function lExamNextBtn(ok,label,fn){
  return lPrimary(fn,label,!ok)}
function lExamRender(animate,preserve){var area=lArea();if(!area||!lSessionCurrent(LE)||LE.finished)return;
  var h='<section class="listening-view'+(animate?' learning-view-enter':'')+'"><header class="reading-title"><p class="listening-kicker">Экзамен · '+(LE.stage+1)+' из 3</p><h2 class="learning-view-title">'+(LE.stage===0?'Соответствия':LE.stage===1?'Верно · Неверно · Не сказано':'Интервью')+'</h2><p>Ответы и транскрипты откроются только после завершения всех трёх этапов.</p></header>';
  if(LE.stage===0){var set=LE.m;
    h+='<section class="listening-card listening-statements"><h2>Утверждения</h2><ol>'+set.st.map(function(x){return '<li>'+rEsc(x)+'</li>'}).join('')+'</ol>'+lExamCtl()+'</section>';
    set.sp.forEach(function(_,si){var L=lSpeakerLabel(si);h+='<section class="listening-card listening-question"><h2>Говорящий '+L+'</h2><div class="listening-choice-list listening-choice-list--compact" role="radiogroup" aria-label="Ответ для говорящего '+L+'">'
      +set.st.map(function(_,ti){var on=LE.selM[si]===ti;return '<button type="button" role="radio" aria-label="Говорящий '+L+', утверждение '+(ti+1)+'" aria-checked="'+String(on)+'"'+lRadioAttrs(on,ti,LE.selM[si]!==null)+' data-exam-field="selM-'+si+'-'+ti+'" class="aisy-choice listening-choice '+(on?'is-selected':'')+'" onclick="lExamPick(\'selM\','+si+','+ti+')">'+(ti+1)+(on?'<small>Выбрано</small>':'')+'</button>'}).join('')+'</div></section>'});
    lSetDock('<div class="listening-dock-actions">'+lSecondary('lHub()','К каталогу')+lExamNextBtn(LE.selM.every(function(x){return x!==null}),'Дальше: этап 2','lExamStage(1)')+'</div>');
  }else if(LE.stage===1){var set=LE.tf,LBL=['Верно','Неверно','Не сказано'];
    h+='<section class="listening-card">'+lExamCtl()+'</section>';
    set.st.forEach(function(x,i){h+='<section class="listening-card listening-question"><h2>'+(i+1)+'. '+rEsc(x.t)+'</h2><div class="listening-choice-list" role="radiogroup" aria-label="Ответ на утверждение '+(i+1)+'">'
      +LBL.map(function(label,li){var on=LE.selT[i]===li;return '<button type="button" role="radio" aria-checked="'+String(on)+'"'+lRadioAttrs(on,li,LE.selT[i]!==null)+' data-exam-field="selT-'+i+'-'+li+'" class="aisy-choice listening-choice '+(on?'is-selected':'')+'" onclick="lExamPick(\'selT\','+i+','+li+')">'+label+(on?'<small>Выбрано</small>':'')+'</button>'}).join('')+'</div></section>'});
    lSetDock('<div class="listening-dock-actions">'+lSecondary('lExamStage(0)','Назад: этап 1')+lExamNextBtn(LE.selT.every(function(x){return x!==null}),'Дальше: этап 3','lExamStage(2)')+'</div>');
  }else{var set=LE.iq;
    h+='<section class="listening-card">'+lExamCtl()+'</section>';
    set.qs.forEach(function(q,i){h+='<section class="listening-card listening-question"><h2>'+lInterviewNumber(i)+'. '+rEsc(q.q)+'</h2><div class="listening-choice-list" role="radiogroup" aria-label="Ответ на вопрос '+lInterviewNumber(i)+'">'
      +q.o.map(function(option,oi){var on=LE.selI[i]===oi;return '<button type="button" role="radio" aria-checked="'+String(on)+'"'+lRadioAttrs(on,oi,LE.selI[i]!==null)+' data-exam-field="selI-'+i+'-'+oi+'" class="aisy-choice listening-choice '+(on?'is-selected':'')+'" onclick="lExamPick(\'selI\','+i+','+oi+')">'+rEsc(option)+(on?'<small>Выбрано</small>':'')+'</button>'}).join('')+'</div></section>'});
    lSetDock('<div class="listening-dock-actions">'+lSecondary('lExamStage(1)','Назад: этап 2')+lExamNextBtn(LE.selI.every(function(x){return x!==null}),'Завершить экзамен','lExamFinish()')+'</div>');
  }
  var stable=lRenderQuestions(area,h+'</section>',preserve);var stageAnswers=LE.stage===0?LE.selM:(LE.stage===1?LE.selT:LE.selI);
  lProgress(LE.stage+stageAnswers.filter(function(value){return value!==null}).length/Math.max(1,stageAnswers.length),3,'Этапы полного раздела аудирования');
  var focus=LE.focus;if(focus&&!stable)queueMicrotask(function(){document.querySelector('[data-exam-field="'+focus+'"]')?.focus()});else if(animate)lFocusViewHeading()}
function lExamPick(field,index,value){
  if(!LE||field!==['selM','selT','selI'][LE.stage])return false;
  var max=LE.stage===0?LE.m.st.length:LE.stage===1?3:LE.iq.qs[index]?.o.length;
  return lPick(LE,LE[field],index,value,max,function(){lExamRender(false,true)},field==='selM',field+'-'+index+'-'+value);
}
function lExamStage(stage){
  var session=LE;if(!lSessionCurrent(session)||session.finished||Math.abs(stage-session.stage)!==1||stage<0||stage>2)return false;
  var origin=session.stage;
  if(stage>session.stage&&![session.selM,session.selT,session.selI][session.stage].every(function(answer){return answer!==null}))return false;
  lStopListening();
  return lWithWorkflow(function(work){
    if(LE!==session||session.stage!==origin||lSnapshotId(work.record.runner)!==lSessionId(session)||work.record.runner.phase!=='question')return false;
    lStopListening();
    var before=session.stage;session.stage=stage;
    if(!lPersistRunner(session,work)){session.stage=before;return false}
    session.focus=null;lExamRender(true);return true;
  });
}
function lTogglePause(button){
  var session=LE||LM||LT||LI,record=lRead(currentOwnerBinding());
  if(!lSessionCurrent(session)||!record)return false;
  if(record.revision!==L_REVISION)return lConflict(record);
  return button?.getAttribute('aria-pressed')==='true'?lResume():lPause();
}
function lExamFinish(restoring=false){
  var session=LE;
  if(!lSessionCurrent(session)||(session.finished&&!restoring)
    ||![session.selM,session.selT,session.selI].every(function(values){return values.every(function(value){return value!==null})}))return false;
  lStopListening();
  if(restoring){lRenderExamResult(session);return true}
  return lCompletionLock(session,[session.evidence.gist,session.evidence.detail],function(work,deliveries){
    if(LE!==session||lSnapshotId(work.record.runner)!==lSessionId(session)||work.record.runner.phase!=='question')return false;
    lStopListening();
    var endedAt=Date.now(),elapsedMs=Math.max(work.record.runner.elapsedMs,lExamElapsed(session,endedAt)),progress=lProgressState(work.record);
    var scores=lExamScores(session),r=progress.lis;
    for(var part of scores){
      r[part.key].tot+=part.count;r[part.key].ok+=part.score;
      lCompleteHistory(progress,{set:part.set,help:session.help[part.format]},part.score,part.max,endedAt);
    }
    progress.lisExam=examModule.record(progress.lisExam,scores.reduce(function(total,part){return total+part.score},0));
    r.done++;
    var receipts=listeningModule.examEvidenceSlices({matching:scores[0].score,matchingMax:scores[0].max,trueFalse:scores[1].score,
      trueFalseMax:scores[1].max,interview:scores[2].score,interviewMax:scores[2].max},elapsedMs)
      .map(function(slice){
        var index=slice.activityId===listeningModule.activityId('matching')?0:1;
        var evidence=index===0?session.evidence.gist:session.evidence.detail;
        evidence={...evidence,metadata:{...evidence.metadata,rewardKind:'full_section',rewardSessionId:session.evidence.gist.id}};
        return lEvidenceEntry(evidence,{score:slice.score,maxScore:slice.maxScore,durationMs:slice.durationMs},work.owner,deliveries[index]);
      });
    var completed={...session,finished:true,finishedAt:endedAt,elapsedMs:elapsedMs},snapshot=lSnapshot(completed);
    if(!lCommit(work,snapshot,progress,[...work.record.pending,...receipts]))return false;
    lSync();lRenderExamResult(completed);
    if(!lArchive(snapshot))lNetworkState('error',L_REVIEW_ERROR);else lNetworkState();
    lFlushEvidence();lGen();return true;
  });
}
function lExamScores(session){
  return [
    {key:'m',format:'matching',set:session.m,max:lMatchingMax(session.m),count:session.selM.length,score:listeningModule.scoreSelections(session.selM,session.m.a)},
    {key:'tf',format:'true_false',set:session.tf,max:session.tf.st.length,count:session.selT.length,score:listeningModule.scoreSelections(session.selT,session.tf.st.map(function(item){return item.a}))},
    {key:'iq',format:'interview',set:session.iq,max:session.iq.qs.length,count:session.selI.length,score:listeningModule.scoreSelections(session.selI,session.iq.qs.map(function(item){return item.a}))}
  ];
}
function lRenderExamResult(session){
  L_CONTEXT_RESULT=session;clearInterval(session.iv);
  var sec=Math.floor(session.elapsedMs/1000),LBL=['Верно','Неверно','Не сказано'];
  var [matching,dialog,interview]=lExamScores(session);
  var matchingMax=matching.max,trueFalseMax=dialog.max,interviewMax=interview.max;
  var voiceResult=session.archived?null:prepareVoiceTutorContextResult({module:'listening',set:session.iq,selections:session.selI});
  var okM=matching.score,okT=dialog.score,okI=interview.score;
  var total=okM+okT+okI;
  var rows='';
  session.m.a.forEach(function(a,si){if(session.selM[si]!==a)
    rows+='<article class="listening-card listening-question is-incorrect"><h2>Ошибка · говорящий '+lSpeakerLabel(si)+'</h2><p>Правильный ответ: '+(a+1)+'. '+rEsc(session.m.st[a])+'</p><p>'+rEsc(session.m.k[si])+'</p></article>'});
  session.tf.st.forEach(function(x,i){if(session.selT[i]!==x.a)
    rows+='<article class="listening-card listening-question is-incorrect"><h2>Ошибка · утверждение '+(i+1)+'</h2><p>Правильный ответ: '+LBL[x.a]+'</p><p>«'+rEsc(x.ev)+'» — '+rEsc(x.e)+'</p></article>'});
  session.iq.qs.forEach(function(q,i){if(session.selI[i]!==q.a){var voiceSlot='';
    if(voiceResult)voiceSlot=voiceResult.resultSlot(q,i);
    rows+='<article class="listening-card listening-question is-incorrect"><h2>Ошибка · вопрос '+lInterviewNumber(i)+'</h2><p>Правильный ответ: '+rEsc(q.o[q.a])+'</p><p>«'+rEsc(q.ev)+'» — '+rEsc(q.e)+'</p>'+voiceSlot+'</article>'}});
  var tr1=lTranscript(session.m.sp.map(function(sp,i){return{s:i%2,t:'Speaker '+lSpeakerLabel(i)+'. '+sp.t}}),[]);
  var tr2=lTranscript(session.tf.d,session.tf.st.map(function(x){return x.ev}));
  var tr3=lTranscript(session.iq.d,session.iq.qs.map(function(q){return q.ev}));
  LE=null;
  var parts=[['Соответствия',okM,matchingMax],['Верно/неверно',okT,trueFalseMax],['Интервью',okI,interviewMax]];
  var max=examModule.maxScore(parts),weak=examModule.weakestSection(parts);
  lTimerSemantics(false);setTxt('l_today','Результат: '+total+' из '+max);
  var area=lArea(),resultView=L_VIEW_GENERATION;
  area.innerHTML='<section class="listening-view"><header class="reading-title aisy-learning-feedback-head">'+lIllustration('progress-folder')+'<h2 class="learning-view-title">'+total+' из '+max+'</h2><p>Время: '+gExamFmt(sec)+' · '+rEsc(examModule.sectionLine(parts))+'</p></header>'
    +(total<max?'<p class="listening-notice listening-notice--warning">Слабое место: '+weak.label.toLowerCase()+' — потренируй отдельно.</p>':'<p class="listening-notice">Верно по всем трём форматам.</p>')
    +(rows||'<section class="listening-card listening-question is-correct"><h2>Верно</h2><p>Ошибок нет.</p></section>')+tr1+tr2+tr3+'</section>';
  lProgress(total,max,'Результат полного раздела аудирования');
  lSetDock(session.archived?lReviewDock():'<div class="listening-dock-actions">'+lSecondary('lHub()','К каталогу')+lPrimary('lExamRestart()','Новая попытка',false)+'</div>');
  if(voiceResult)registerVoiceTutorContextResult(voiceResult,session.authority,function(){return L_CONTEXT_RESULT===session&&lRequestCurrent(resultView,session.authority)&&!LE}).catch(function(error){return lVoiceOwnerError(error,session.authority)});
  lAnim('win','.32s');lFocusViewHeading()}
/* ---- фоновая ИИ-генерация комплектов аудирования ---- */
function lPool(kind,base){var ai=(S&&S.lisAi&&S.lisAi[kind])||[];
  if(kind==='iq')ai=ai.filter(function(set){return set&&set.voice&&set.qs&&set.qs.every(function(q){return q.voice})});
  return listeningModule.pool(base,ai)}
var L_GEN=false,L_GEN_RUN=0;
async function lGen(){
  if(L_GEN)return;if(typeof SRV==='undefined'||!SRV||!TOKEN)return;
  var authority=currentOwnerBinding(),request=L_VIEW_GENERATION,generation=++L_AI_GENERATION;
  if(!authority||!lRequestCurrent(request,authority))return;
  S.lisAi=S.lisAi||{m:[],tf:[],iq:[]};
  var kind=null;
  if(lMatchingPool().length<5)kind='m';
  else if(lTrueFalsePool().length<5)kind='tf';
  else if(lInterviewPool().length<5)kind='iq';
  if(!kind)return;L_GEN=true;var run=++L_GEN_RUN;
  try{
    var d,item=null;
    async function generate(operation){
      var payload=await generateAiContent(operation,{}, {'X-EasyBoost-Expected-Owner':authority.username});
      if(generation!==L_AI_GENERATION||!lRequestCurrent(request,authority))return null;
      if(apiResponseOwner(payload)!==authority.username){await invalidateLearningAuthority({owner:authority.username,ownerGeneration:authority.generation});return null}
      return payload;
    }
    if(kind==='m'){
      d=await generate('listening_matching');
      if(d&&Array.isArray(d.st)&&d.st.length===5&&Array.isArray(d.sp)&&d.sp.length===4
        &&Array.isArray(d.a)&&d.a.length===4&&d.a.every(function(x){return x>=0&&x<5})&&new Set(d.a.map(Number)).size===4
        &&Array.isArray(d.k)&&d.k.length===4&&d.sp.every(function(s){return s&&s.t})){
        item={st:d.st.map(String),sp:d.sp.map(function(s){return{t:String(s.t)}}),a:d.a.map(Number),k:d.k.map(String)}}
    }else if(kind==='tf'){
      d=await generate('listening_true_false');
      if(d&&Array.isArray(d.d)&&d.d.length>=5&&d.d.every(function(x){return x&&x.t&&(x.s===0||x.s===1)})
        &&Array.isArray(d.st)&&d.st.length===5
        &&d.st.every(function(x){return x&&x.t&&x.a>=0&&x.a<3&&x.ev&&x.e})
        &&d.st.some(function(x){return +x.a===2})){
        item={d:d.d.map(function(x){return{s:+x.s,t:String(x.t)}}),st:d.st.map(function(x){return{t:String(x.t),a:+x.a,ev:String(x.ev),e:String(x.e)}})}}
    }else{
      d=await generate('listening_interview');
      if(d&&Array.isArray(d.d)&&d.d.length>=6&&d.d.every(function(x){return x&&x.t&&(x.s===0||x.s===1)})
        &&Array.isArray(d.qs)&&d.qs.length===4
        &&d.qs.every(function(q){return q&&q.q&&Array.isArray(q.o)&&q.o.length===3&&q.a>=0&&q.a<3&&q.ev&&q.e})){
        var voice=d.voice_tutor,hasVoice=voice&&voice.set_id&&voice.revision===1&&Array.isArray(voice.item_ids)&&voice.item_ids.length===4;
        if(hasVoice)item={d:d.d.map(function(x){return{s:+x.s,t:String(x.t)}}),voice:{id:String(voice.set_id),revision:1},qs:d.qs.map(function(q,i){return{q:String(q.q),o:q.o.map(String),a:+q.a,ev:String(q.ev),e:String(q.e),voice:{id:String(voice.item_ids[i]),revision:1}}})}}
    }
    if(item&&generation===L_AI_GENERATION&&lRequestCurrent(request,authority)){S.lisAi[kind]=(S.lisAi[kind]||[]).concat([item]);save()}
  }catch(error){if(apiIsAuthorityFailure(error))await invalidateLearningAuthority({owner:authority.username,ownerGeneration:authority.generation})}
  if(run!==L_GEN_RUN)return;L_GEN=false;
  try{var need=lMatchingPool().length<5||lTrueFalsePool().length<5||lInterviewPool().length<5;
    if(need&&generation===L_AI_GENERATION&&lRequestCurrent(request,authority)){clearTimeout(L_GEN_TIMER);L_GEN_TIMER=setTimeout(lGen,4000)}}catch(e){}}
registerRouteHook(function(id){if(id==='scr4')initListening();else{
  lExamPause();lStopListening();L_REPLACEMENT=null;
  L_VIEW_GENERATION++;L_AI_GENERATION++;L_GEN_RUN++;L_GEN=false;clearTimeout(L_GEN_TIMER);L_GEN_TIMER=null;lSetDock();lNetworkState();lClockStatus();
}});
window.addEventListener('pagehide',function(){lExamPause();lStopListening()});
function lExamReturnVisible(){
  if(document.hidden||!lSessionCurrent(LE)||LE.finished||!Number.isFinite(LE.pausedAt))return;
  var current=lRead(LE.authority);
  if(LE.clockUnsaved&&current?.revision===L_REVISION&&lSnapshotId(current.runner)===lSessionId(LE))lExamResume();
  else lRestoreRunner(current);
}
document.addEventListener('visibilitychange',function(){
  if(!document.hidden){lExamReturnVisible();return}
  if(lRouteCurrent()&&!lExamPause())lStopListening();
});
window.addEventListener('pageshow',function(event){
  if(event.persisted)lExamReturnVisible();
});
window.addEventListener('online',function(){
  if(L_LEGACY_RESTORE&&!L_LEGACY_RESTORE.browsing&&lRequestCurrent(L_LEGACY_RESTORE.view,L_LEGACY_RESTORE.owner))lRetryLegacy();
});
window.addEventListener('storage',function(event){
  var owner=currentOwnerBinding();if(!owner||!lRouteCurrent())return;
  if(event.key!=='easyboost.listening-workflow.v1:'+encodeURIComponent(owner.username)+':'+owner.generation)return;
  var record=lRead(owner);if(record&&record.revision!==L_REVISION)lConflict(record);
});
registerScreenGenerator('scr4',genListening);
registerAuthorityReset(function(authority){
  L_VIEW_GENERATION++;L_AI_GENERATION++;L_GEN_RUN++;L_GEN=false;clearTimeout(L_GEN_TIMER);L_GEN_TIMER=null;L_REPLACEMENT=null;L_LEGACY_RESTORE=null;L_REVISION=0;
  if(!L_OWNER||authority?.owner!==L_OWNER.username||authority?.ownerGeneration!==L_OWNER.generation)return;
  if(LE?.iv)clearInterval(LE.iv);lStopListening();LM=null;LT=null;LI=null;LE=null;L_OWNER=null;L_CONTEXT_RESULT=null;LPLAYS=0;lSetDock();lNetworkState();
});

/* Имена для обработчиков этого экрана: загрузчик кладёт их на window вместе с чанком. */
export {
  LE,LI,LT,
  hasActiveListeningPractice,initListening,launchListeningPractice,
  lExam,lExamPick,lExamStage,lExamFinish,lExamPlay,lExamRender,lExamRestart,lExamResume,lExamStart,lHub,lIq,lIqCheck,lIqNext,lIqPick,
  lMt,lMtCheck,lMtLines,lMtNext,lMtPick,lPlay,lRadioKey,lTf,lTfCheck,lTfNext,lTfPick,
  lTogglePause,lRestoreRunner,lRetryLegacy,lResolveLegacy,lOpenReview,lOpenDisputedDraft,lConfirmReplacement,lStopListening,
};
