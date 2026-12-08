(function createProgressSync(global){
  const LEGACY_STORAGE_KEY='easyboost_pending_modules_v2';
  const STORAGE_KEY='easyboost_pending_modules_v3';
  const ATTEMPT_STORAGE_KEY='easyboost_pending_module_attempts_v1';
  // An older tab may still send ordinary outbox rows on its original route.
  const READING_FULL_STORAGE_KEY='easyboost_pending_reading_full_submissions_v1';
  const GRAMMAR_EVENT_STORAGE_KEY='easyboost_pending_grammar_mastery_events_v1';
  const MAX_PENDING_ATTEMPTS=20;
  const MAX_PENDING_GRAMMAR_EVENTS=20;
  const MAX_ATTEMPT_BYTES=20_000;
  const MAX_READING_RECEIPT_BYTES=128_000;
  const GRAMMAR_SYNC_CHANNEL='easyboost-grammar-mastery-sync-v1';
  const NON_SYNC_PROGRESS_MODULES=new Set(['grammarMastery','grammarRunner','grammarLastResult','readingTrainingDraft','readingPilotDraft','readingFullProgress','listeningRunner','listeningReviewHistory','listeningWorkflow','listeningCompletionOutbox','vocabularyRunner','wordProgressOutbox','writingComparisons','works','essays','writingAttemptIds']);
  if(global.EasyBoostAndroidRuntime){
    NON_SYNC_PROGRESS_MODULES.add('drafts');
    NON_SYNC_PROGRESS_MODULES.add('writingRevisions');
  }
  let baseline={};
  const flushingByOwner=new Map();
  const handingOffListening=new Map();
  const sendingReadingFull=new Map();
  let listeningHandoff=null;
  let owner=null;
  let ownerAuthGeneration=null;
  const grammarSyncListeners=new Set();
  const ownerDeletedListeners=new Set();
  const incarnation=global.EasyBoostOwnerIncarnation;
  let grammarSyncChannel=null;

  function clone(value){return JSON.parse(JSON.stringify(value==null?null:value))}
  function progressFields(value){return value&&typeof value==='object'&&!Array.isArray(value)?value:null}
  function mergeModules(previous,next){
    const merged={...previous,...next};
    if(progressFields(previous.prog)&&progressFields(next.prog))merged.prog={...previous.prog,...next.prog};
    return merged;
  }
  function synchronizedModules(value){const result=clone(value||{});NON_SYNC_PROGRESS_MODULES.forEach(function(key){delete result[key]});return result}
  function equal(left,right){try{return JSON.stringify(left)===JSON.stringify(right)}catch(_){return false}}
  function canonicalJson(value){
    if(Array.isArray(value))return'['+value.map(canonicalJson).join(',')+']';
    if(value&&typeof value==='object')return'{'+Object.keys(value).sort().map(function(key){return JSON.stringify(key)+':'+canonicalJson(value[key])}).join(',')+'}';
    return JSON.stringify(value)
  }
  function canonicalEqual(left,right){try{return canonicalJson(left)===canonicalJson(right)}catch(_){return false}}
  function readModuleStore(){
    try{
      const parsed=JSON.parse(localStorage.getItem(STORAGE_KEY)||'null');
      return parsed&&parsed.version===3&&parsed.owners&&typeof parsed.owners==='object'?parsed:{version:3,owners:{}}
    }catch(_){return {version:3,owners:{}}}
  }
  function writeModuleStore(store){
    try{
      const owners=store&&store.owners&&typeof store.owners==='object'?store.owners:{};
      if(!Object.keys(owners).length)localStorage.removeItem(STORAGE_KEY);
      else localStorage.setItem(STORAGE_KEY,JSON.stringify({version:3,owners:owners}));
      return true
    }catch(_){return false}
  }
  function readPending(ownerKey=owner){const store=readModuleStore();return ownerKey&&store.owners[ownerKey]||null}
  function pendingMatchesOwner(pending,ownerKey=owner){
    if(!pending||!ownerKey)return false;
    const generation=Number.isSafeInteger(pending.ownerGeneration)?pending.ownerGeneration:0;
    return ownerAuthorityCurrent(ownerKey)&&generation===ownerAuthGeneration
  }
  function clearPending(ownerKey=owner,sentModules=null){
    if(!ownerKey)return false;
    const store=readModuleStore(),pending=store.owners[ownerKey];
    if(!pending)return true;
    if(sentModules&&pending.modules&&typeof pending.modules==='object'){
      const remaining={...pending.modules};
      for(const key of Object.keys(sentModules)){
        if(equal(remaining[key],sentModules[key]))delete remaining[key];
        else if(key==='prog'&&progressFields(remaining.prog)&&progressFields(sentModules.prog)){
          const fields={...remaining.prog};
          for(const [field,value] of Object.entries(sentModules.prog))if(equal(fields[field],value))delete fields[field];
          if(Object.keys(fields).length)remaining.prog=fields;else delete remaining.prog;
        }
      }
      if(Object.keys(remaining).length)store.owners[ownerKey]={modules:remaining,queuedAt:pending.queuedAt||Date.now(),ownerGeneration:pending.ownerGeneration};
      else delete store.owners[ownerKey]
    }else delete store.owners[ownerKey];
    return writeModuleStore(store)
  }
  function normalizedOwner(value){const result=String(value||'').trim();return result&&result.length<=128?result:null}
  function readAttemptStore(storageKey=ATTEMPT_STORAGE_KEY){
    try{
      const parsed=JSON.parse(localStorage.getItem(storageKey)||'null');
      return parsed&&parsed.version===1&&parsed.owners&&typeof parsed.owners==='object'?parsed:{version:1,owners:{}}
    }catch(_){return {version:1,owners:{}}}
  }
  function readGrammarEventStore(){
    try{
      const parsed=JSON.parse(localStorage.getItem(GRAMMAR_EVENT_STORAGE_KEY)||'null');
      if(!parsed||![1,2].includes(parsed.version)||!parsed.owners||typeof parsed.owners!=='object')return{version:2,owners:{}};
      const owners={};
      Object.keys(parsed.owners).forEach(function(ownerKey){
        const entry=parsed.owners[ownerKey];
        if(parsed.version===1&&Array.isArray(entry))owners[ownerKey]={ownerGeneration:0,batches:entry};
        else if(parsed.version===2&&entry&&Number.isSafeInteger(entry.ownerGeneration)&&Array.isArray(entry.batches))owners[ownerKey]={ownerGeneration:entry.ownerGeneration,batches:entry.batches}
      });
      return{version:2,owners:owners}
    }catch(_){return {version:2,owners:{}}}
  }
  function writeGrammarEventStore(store){
    try{
      const owners=store&&store.owners&&typeof store.owners==='object'?store.owners:{};
      if(!Object.keys(owners).length)localStorage.removeItem(GRAMMAR_EVENT_STORAGE_KEY);
      else localStorage.setItem(GRAMMAR_EVENT_STORAGE_KEY,JSON.stringify({version:2,owners:owners}));
      return true
    }catch(_){return false}
  }
  function ownerGrammarBatches(store,ownerKey=owner){
    const entry=ownerKey&&store.owners[ownerKey],authority=ownerKey&&ownerAuthSnapshot(ownerKey);
    if(!entry||!authority||authority.deleted||entry.ownerGeneration!==authority.ownerGeneration
      ||ownerKey===owner&&entry.ownerGeneration!==ownerAuthGeneration)return[];
    return entry.batches.flatMap(function(item){
      if(item&&Array.isArray(item.events)&&item.events.length)return[{id:String(item.id||item.events[0]?.event?.id||''),events:item.events}];
      if(item&&item.event)return[{id:String(item.event.id||''),events:[item]}];
      return[]
    })
  }
  function ownerGrammarEvents(store,ownerKey=owner){return ownerGrammarBatches(store,ownerKey).flatMap(function(batch){return batch.events})}
  function writeAttemptStore(store,storageKey=ATTEMPT_STORAGE_KEY){
    try{
      const owners=store&&store.owners&&typeof store.owners==='object'?store.owners:{};
      if(!Object.keys(owners).length)localStorage.removeItem(storageKey);
      else localStorage.setItem(storageKey,JSON.stringify({version:1,owners:owners}));
      return true
    }catch(_){return false}
  }
  function ownerAttempts(store,ownerKey=owner){return ownerKey&&Array.isArray(store.owners[ownerKey])?store.owners[ownerKey]:[]}
  function attemptGeneration(item){return Number.isSafeInteger(item&&item._ownerGeneration)?item._ownerGeneration:0}
  function publicAttempt(item){if(!item||typeof item!=='object')return item;const result={...item};delete result._ownerGeneration;return result}
  function availableModuleAttemptSlots(ownerKey=owner){return Math.max(0,MAX_PENDING_ATTEMPTS
    -ownerAttempts(readAttemptStore(),ownerKey).length-2*ownerAttempts(readAttemptStore(READING_FULL_STORAGE_KEY),ownerKey).length)}
  function isOwnerDeleted(ownerKey){return incarnation.isDeleted(ownerKey)}
  function ownerAuthSnapshot(ownerKey=null){return incarnation.snapshot(ownerKey)}
  function markOwnerDeleted(ownerKey){return incarnation.markDeleted(ownerKey)}
  function observeOwnerDeleted(update){return incarnation.observeDeleted(update)}
  async function purgeEgeMockCaches(){
    const cacheStorage=global.caches;
    if(!cacheStorage||typeof cacheStorage.keys!=='function'||typeof cacheStorage.delete!=='function')return true;
    try{
      const names=await cacheStorage.keys();
      const exact=names.filter(function(name){return name.startsWith('easyboost-ege-mock-assets-v1-')
        ||name.startsWith('easyboost-ege-mock-form-v1-')});
      const deleted=await Promise.all(exact.map(function(name){return cacheStorage.delete(name)}));
      return deleted.every(Boolean)
    }catch(_){return false}
  }
  async function purgeOwnedRecordings(ownerKey,ownerGeneration,databaseName){
    const indexedDB=global.indexedDB;
    if(!indexedDB||typeof indexedDB.open!=='function')return true;
    return new Promise(function(resolve){
      let settled=false,created=false;
      const finish=function(value){if(settled)return;settled=true;resolve(Boolean(value))};
      let request;
      try{request=indexedDB.open(databaseName,1)}catch(_){finish(false);return}
      request.onupgradeneeded=function(){created=true;try{request.transaction&&request.transaction.abort()}catch(_){}};
      request.onerror=function(){finish(created)};
      request.onsuccess=function(){
        const database=request.result;
        if(created||!database.objectStoreNames||!database.objectStoreNames.contains('recordings')){
          try{database.close()}catch(_){}finish(true);return
        }
        let transaction;
        try{transaction=database.transaction('recordings','readwrite');const cursorRequest=transaction.objectStore('recordings').openCursor();
          cursorRequest.onerror=function(){try{transaction.abort()}catch(_){}};
          cursorRequest.onsuccess=function(){const cursor=cursorRequest.result;if(!cursor)return;
            const binding=cursor.value&&cursor.value.binding||{};
            if(!binding.username||(binding.username===ownerKey&&binding.ownerGeneration===ownerGeneration))cursor.delete();
            cursor.continue()
          }
        }catch(_){try{database.close()}catch(__){}finish(false);return}
        transaction.oncomplete=function(){try{database.close()}catch(_){}finish(true)};
        transaction.onerror=function(){try{database.close()}catch(_){}finish(false)};
        transaction.onabort=function(){try{database.close()}catch(_){}finish(false)}
      }
    })
  }
  async function purgeOwnerLocalData(ownerKey,ownerGeneration=0,ownerLockToken=null){
    const moduleStore=readModuleStore(),attemptStore=readAttemptStore(),grammarStore=readGrammarEventStore();
    const readingStore=readAttemptStore(READING_FULL_STORAGE_KEY);
    delete moduleStore.owners[ownerKey];delete attemptStore.owners[ownerKey];delete grammarStore.owners[ownerKey];delete readingStore.owners[ownerKey];
    const readingDraftsCleared=global.EasyBoostStore?.clearReadingDrafts?.(ownerKey,ownerGeneration)!==false;
    const listeningWorkflowCleared=global.EasyBoostStore?.clearListeningWorkflow?.(ownerKey,ownerGeneration)!==false;
    const listeningReviewsCleared=global.EasyBoostStore?.clearListeningReviewHistory?.(ownerKey,ownerGeneration)!==false;
    let snapshot=global.EasyBoostStore?.clearWordProgressJournal?.(ownerKey,ownerGeneration)!==false;try{localStorage.removeItem('eb_data_'+ownerKey);localStorage.removeItem('eb_data_'+ownerKey+'_g'+ownerGeneration);
      localStorage.removeItem('easyboost.grammar-mission-outbox.v1:'+encodeURIComponent(ownerKey)+':g'+ownerGeneration);
      localStorage.removeItem('easyboost-ege-mock-written-v1:'+ownerKey+':'+ownerGeneration);
      localStorage.removeItem('easyboost-ege-mock-written-v1:'+ownerKey+':'+ownerGeneration+':invalidation');
      localStorage.removeItem('easyboost-ege-mock-oral-v1:'+ownerKey+':'+ownerGeneration);
      localStorage.removeItem('easyboost.writing-evaluation.v1:'+encodeURIComponent(ownerKey)+':'+ownerGeneration);
      const writingOwner=encodeURIComponent(ownerKey)+':'+ownerGeneration;
      localStorage.removeItem('easyboost.writing-recovery.v1:'+writingOwner);
      localStorage.removeItem('easyboost.writing-preparation.v1:'+writingOwner);
      localStorage.removeItem('easyboost.writing-practice.v1:'+writingOwner);
      localStorage.removeItem('easyboost.writing-selfcheck.v1:'+writingOwner);
      global.sessionStorage?.removeItem('easyboost.writing-recovery.v1:'+writingOwner+':selection')}catch(_){snapshot=false}
    const modulesCleared=writeModuleStore(moduleStore);
    const attemptsCleared=writeAttemptStore(attemptStore);
    const readingCleared=writeAttemptStore(readingStore,READING_FULL_STORAGE_KEY);
    const grammarCleared=writeGrammarEventStore(grammarStore);
    let marker=true,runtime=true,overview=true;
    if(ownerLockToken){
      marker=incarnation.clearMatchingStorageLocked(ownerKey,'eb_current',function(raw){try{const value=JSON.parse(raw);
        return value&&value.owner===ownerKey&&value.ownerGeneration===ownerGeneration}catch(_){return ownerGeneration===0&&raw===ownerKey}},ownerLockToken);
      const runtimeKey='easyboost.adaptive.execution.v1:'+encodeURIComponent(ownerKey)+':g'+ownerGeneration;
      runtime=incarnation.clearMatchingStorageLocked(ownerKey,runtimeKey,function(raw){try{const value=JSON.parse(raw);
        return value&&value.owner===ownerKey&&(value.version===3?0:value.ownerGeneration)===ownerGeneration}catch(_){return false}},ownerLockToken);
      if(ownerGeneration===0)runtime=incarnation.clearMatchingStorageLocked(ownerKey,'easyboost.adaptive.execution.v1',function(raw){try{const value=JSON.parse(raw);
        return value&&value.owner===ownerKey&&(value.version===3||value.ownerGeneration===0)}catch(_){return false}},ownerLockToken)&&runtime;
      const overviewKey='easyboost.adaptive.overview.v1:'+encodeURIComponent(ownerKey)+':g'+ownerGeneration;
      overview=incarnation.clearMatchingStorageLocked(ownerKey,overviewKey,function(raw){try{const value=JSON.parse(raw);
        return value&&value.owner===ownerKey&&(value.version==='adaptive-overview-cache-v1'?0:value.ownerGeneration)===ownerGeneration}catch(_){return false}},ownerLockToken)
      if(ownerGeneration===0)overview=incarnation.clearMatchingStorageLocked(ownerKey,'easyboost.adaptive.overview.v1',function(raw){try{const value=JSON.parse(raw);
        return value&&value.owner===ownerKey&&(value.version==='adaptive-overview-cache-v1'?0:value.ownerGeneration)===0}catch(_){return false}},ownerLockToken)&&overview
    }
    const [oralMedia,speakingDrafts]=await Promise.all([
      purgeOwnedRecordings(ownerKey,ownerGeneration,'easyboost-ege-mock-oral-media-v1'),
      purgeOwnedRecordings(ownerKey,ownerGeneration,'easyboost-speaking-recording-drafts-v1'),
    ]);
    const egeCaches=await purgeEgeMockCaches();
    return modulesCleared&&attemptsCleared&&readingCleared&&readingDraftsCleared&&listeningWorkflowCleared&&listeningReviewsCleared&&grammarCleared&&snapshot&&marker&&runtime&&overview&&oralMedia&&speakingDrafts&&egeCaches
  }
  function durableOwnerAuthorityMatches(ownerKey,generation){
    if(!ownerKey||!Number.isSafeInteger(generation))return false;
    const authority=ownerAuthSnapshot(ownerKey);
    return !authority.deleted&&authority.ownerGeneration===generation
  }
  function ownerAuthorityMatches(ownerKey,generation){
    return ownerKey===owner&&ownerAuthGeneration===generation&&durableOwnerAuthorityMatches(ownerKey,generation)
  }
  function ownerAuthorityCurrent(ownerKey=owner){return ownerAuthorityMatches(ownerKey,ownerAuthGeneration)}
  function ownerBoundGeneration(ownerKey=owner){return ownerKey===owner&&Number.isSafeInteger(ownerAuthGeneration)
    &&durableOwnerAuthorityMatches(ownerKey,ownerAuthGeneration)?ownerAuthGeneration:null}
  function currentOwnerBinding(){const generation=ownerBoundGeneration(owner);return owner&&Number.isSafeInteger(generation)
    ?{username:owner,generation:generation}:null}
  function setOwner(value){
    const nextOwner=normalizedOwner(value);
    if(nextOwner!==owner)baseline={};
    owner=nextOwner;ownerAuthGeneration=owner?ownerAuthSnapshot(owner).ownerGeneration:null;
    try{localStorage.removeItem(LEGACY_STORAGE_KEY)}catch(_){}
    global.EasyBoostGrammarMissionOutbox?.ownerChanged?.();
    if(owner)queueMicrotask(function(){if(owner===nextOwner)void global.EasyBoostGrammarMissionOutbox?.flushUntilIdle?.()});
    return owner
  }
  async function confirmOwner(value,authGuard={},callbacks={}){const nextOwner=normalizedOwner(value);if(!nextOwner)return null;
    const committed=await incarnation.commitOwnerAdoption(nextOwner,{...authGuard,revive:true},callbacks);
    if(!committed)return null;publishOwnerRevived(nextOwner,committed);return setOwner(nextOwner)}
  async function adoptOwner(value,expectedGeneration,callbacks={}){const nextOwner=normalizedOwner(value);if(!nextOwner)return null;
    const committed=await incarnation.commitOwnerAdoption(nextOwner,{ownerScoped:true,ownerGeneration:expectedGeneration,revive:false},callbacks);
    return committed?setOwner(nextOwner):null}
  async function clearOwner(){
    if(!owner)return false;
    const ownerKey=owner;
    const locks=global.navigator&&global.navigator.locks;
    const previousGeneration=ownerAuthGeneration;
    const mutate=async function(token){const tombstone=markOwnerDeleted(ownerKey);
      if(owner===ownerKey){owner=null;ownerAuthGeneration=null;baseline={}}publishOwnerDeleted(ownerKey,tombstone);
      const cleared=await purgeOwnerLocalData(ownerKey,previousGeneration,token);return{tombstone:tombstone,cleared:cleared}};
    const outcome=await (locks&&typeof locks.request==='function'?withGrammarQueueLock(mutate,ownerKey):mutate());
    const tombstone=outcome&&outcome.tombstone||{saved:false,ownerGeneration:ownerAuthSnapshot(ownerKey).ownerGeneration,globalGeneration:ownerAuthSnapshot(ownerKey).globalGeneration};
    const cleared=Boolean(outcome&&outcome.cleared);
    if(owner===ownerKey){owner=null;ownerAuthGeneration=null;baseline={}}
    if(cleared!==true)return cleared&&cleared.code?cleared:grammarQueueError('GRAMMAR_MASTERY_QUEUE_WRITE_FAILED','Не удалось полностью удалить локальные данные аккаунта.');
    if(!tombstone.saved)return grammarQueueError('GRAMMAR_MASTERY_QUEUE_WRITE_FAILED','Локальные данные удалены, но браузер не смог сохранить запрет на восстановление аккаунта.');
    return true
  }
  async function deleteOwner(removeRemote){
    if(!owner||typeof removeRemote!=='function')return false;
    const ownerKey=owner;
    return withGrammarQueueLock(async function(token){
      if(!ownerAuthorityCurrent(ownerKey))return grammarQueueError('GRAMMAR_MASTERY_OWNER_CHANGED','Аккаунт изменился. Войдите снова перед удалением.');
      await removeRemote(ownerKey);
      const previousGeneration=ownerAuthGeneration;
      const tombstone=markOwnerDeleted(ownerKey);
      if(owner===ownerKey){owner=null;ownerAuthGeneration=null;baseline={}}
      publishOwnerDeleted(ownerKey,tombstone);
      const cleared=await purgeOwnerLocalData(ownerKey,previousGeneration,token);
      if(!cleared)return grammarQueueError('GRAMMAR_MASTERY_QUEUE_WRITE_FAILED','Не удалось полностью удалить локальные данные аккаунта.');
      if(!tombstone.saved)return grammarQueueError('GRAMMAR_MASTERY_QUEUE_WRITE_FAILED','Локальные данные удалены, но браузер не смог сохранить запрет на восстановление аккаунта.');
      return true
    },ownerKey)
  }
  function changedModules(progress){
    const modules={};
    for(const [key,value] of Object.entries(progress||{})){
      if(NON_SYNC_PROGRESS_MODULES.has(key)||equal(value,baseline[key]))continue;
      if(key==='prog'&&progressFields(value)){
        const fields=Object.entries(value).filter(([field,current])=>!equal(current,baseline.prog?.[field]));
        if(fields.length)modules.prog=clone(Object.fromEntries(fields));
      }else modules[key]=clone(value);
    }
    return modules;
  }
  function projectListeningModules(modules,ownerKey,generation){
    if(!['lis','lisExam','listeningPilotHistory','prog'].some(key=>Object.hasOwn(modules,key)))return modules;
    const listening=global.EasyBoostStore?.readListeningWorkflow?.({username:ownerKey,generation:generation});
    if(listening?.revision){
      for(const [key,value] of Object.entries(listening.progress))if(Object.hasOwn(modules,key))modules[key]=value;
    }
    const stats=modules.lis||(Object.hasOwn(modules.prog||{},'listen')&&listening?.progress.lis);
    if(stats&&global.EasyBoostListening?.summary){
      modules.prog={...progressFields(modules.prog),listen:global.EasyBoostListening.summary(stats).accuracy};
    }
    return modules;
  }
  function queueModules(modules,ownerKey=owner){
    if(!ownerKey||isOwnerDeleted(ownerKey)||!ownerAuthorityCurrent(ownerKey))return false;
    modules=synchronizedModules(modules);
    const store=readModuleStore(),previous=readPending(ownerKey);
    const merged=projectListeningModules(mergeModules(synchronizedModules((pendingMatchesOwner(previous,ownerKey)&&previous.modules)||{}),modules),
      ownerKey,ownerAuthGeneration);
    if(isOwnerDeleted(ownerKey)||!ownerAuthorityCurrent(ownerKey))return false;
    store.owners[ownerKey]={modules:merged,queuedAt:Date.now(),ownerGeneration:ownerAuthGeneration};return writeModuleStore(store)
  }
  function applyBaseline(modules){baseline=mergeModules(baseline,clone(modules))}

  async function sendModules(ownerKey,expectedGeneration){
    const locks=global.navigator?.locks;
    if(!ownerAuthorityMatches(ownerKey,expectedGeneration)||!locks||typeof locks.request!=='function')return false;
    // Queue writes use the owner lock and can continue while one network request is outstanding.
    // Serialize the absolute POSTs separately so an older value cannot reach the server last.
    return locks.request('easyboost-progress-send:'+encodeURIComponent(ownerKey),{mode:'exclusive'},async function(lock){
      if(!lock||!ownerAuthorityMatches(ownerKey,expectedGeneration))return false;
      const queued=readPending(ownerKey);
      const original=(pendingMatchesOwner(queued,ownerKey)&&queued.modules)||{};
      const modules=projectListeningModules(synchronizedModules(original),ownerKey,expectedGeneration);
      if(!Object.keys(modules).length)return true;
      // The exact values are already durable. A failed transport must not put its stale
      // snapshot back over a more recent value (or resurrect one that has been acknowledged).
      await EasyBoostApi.post('/api/v1/progress/modules',{owner:ownerKey,modules:modules},true);
      return withGrammarQueueLock(function(){
        if(!ownerAuthorityMatches(ownerKey,expectedGeneration))return false;
        if(!clearPending(ownerKey,original))return false;
        applyBaseline(modules);return true
      },ownerKey)
    });
  }
  function moduleAttemptQueueEntry(attempt,expectedGeneration){
    if(!attempt||typeof attempt!=='object'||typeof attempt.id!=='string'||!attempt.id)return null;
    try{
      const candidate={...clone(attempt),_ownerGeneration:expectedGeneration};
      return JSON.stringify(candidate).length<=MAX_ATTEMPT_BYTES?candidate:null
    }catch(_){return null}
  }
  function queueModuleAttempt(attempt,ownerKey=owner,expectedGeneration=ownerAuthGeneration){
    if(!ownerKey||isOwnerDeleted(ownerKey)||!ownerAuthorityMatches(ownerKey,expectedGeneration))return false;
    const candidate=moduleAttemptQueueEntry(attempt,expectedGeneration);if(!candidate)return false;
    const store=readAttemptStore(),attempts=ownerAttempts(store,ownerKey).slice();
    if(!attempts.some(function(item){return item&&item.id===attempt.id})){
      if(availableModuleAttemptSlots(ownerKey)<1)return{status:'queue_full',code:'MODULE_ATTEMPT_QUEUE_FULL'};
      attempts.push(candidate);
    }
    if(isOwnerDeleted(ownerKey)||!ownerAuthorityMatches(ownerKey,expectedGeneration))return false;
    store.owners[ownerKey]=attempts;
    return writeAttemptStore(store)?true:{status:'storage_unavailable',code:'MODULE_ATTEMPT_QUEUE_WRITE_FAILED'}
  }
  function readingSectionQueueError(code){return{queued:false,code}}
  function queueReadingSection(attempts,guard={}){
    const ownerKey=normalizedOwner(guard.owner),expectedGeneration=guard.ownerGeneration;
    if(!ownerAuthorityMatches(ownerKey,expectedGeneration))return Promise.resolve(readingSectionQueueError('OWNER_CHANGED'));
    if(!Array.isArray(attempts)||attempts.length!==2){
      return Promise.resolve(readingSectionQueueError('MODULE_ATTEMPT_INVALID'))
    }
    const candidates=Array.from(attempts,attempt=>attempt?.module==='reading'?moduleAttemptQueueEntry(attempt,expectedGeneration):null);
    if(candidates.some(candidate=>!candidate)||candidates[0].id===candidates[1].id){
      return Promise.resolve(readingSectionQueueError('MODULE_ATTEMPT_INVALID'))
    }
    return withGrammarQueueLock(function(){
      if(!ownerAuthorityMatches(ownerKey,expectedGeneration))return readingSectionQueueError('OWNER_CHANGED');
      const store=readAttemptStore(),pending=ownerAttempts(store,ownerKey).slice();
      for(const candidate of candidates){
        const existing=pending.find(item=>item?.id===candidate.id);
        if(!existing){pending.push(candidate);continue}
        if(attemptGeneration(existing)!==expectedGeneration||!canonicalEqual(publicAttempt(existing),publicAttempt(candidate))){
          return readingSectionQueueError('MODULE_ATTEMPT_CONFLICT')
        }
      }
      if(pending.length-ownerAttempts(store,ownerKey).length>availableModuleAttemptSlots(ownerKey))return readingSectionQueueError('MODULE_ATTEMPT_QUEUE_FULL');
      if(!ownerAuthorityMatches(ownerKey,expectedGeneration))return readingSectionQueueError('OWNER_CHANGED');
      store.owners[ownerKey]=pending;
      return writeAttemptStore(store)?{queued:true}:readingSectionQueueError('MODULE_ATTEMPT_QUEUE_WRITE_FAILED')
    },ownerKey)
  }
  function removeModuleAttempt(id,ownerKey=owner){
    if(!ownerKey)return;
    const store=readAttemptStore(),attempts=ownerAttempts(store,ownerKey).filter(function(item){return item&&item.id!==id});
    if(attempts.length)store.owners[ownerKey]=attempts;else delete store.owners[ownerKey];writeAttemptStore(store)
  }
  async function sendModuleAttempt(attempt,ownerKey,expectedGeneration,ownerLockToken=null){
    if(!ownerAuthorityMatches(ownerKey,expectedGeneration)||attemptGeneration(attempt)!==expectedGeneration)return{stop:true,ownerConflict:true};
    if(attempt.module==='reading'&&attempt.metadata?.readingIncomplete===true
      &&(global.__sub?.username!==ownerKey||global.__sub?.capabilities?.readingIncompleteHistory!==true)){
      return{deferred:true,code:'READING_INCOMPLETE_HISTORY_UNAVAILABLE'}
    }
    try{await EasyBoostApi.post('/api/v1/module-attempts',{...publicAttempt(attempt),owner:ownerKey});
      return withGrammarQueueLock(function(){
        if(!ownerAuthorityMatches(ownerKey,expectedGeneration))return{stop:true,ownerConflict:true};
        removeModuleAttempt(attempt.id,ownerKey);return{sent:true}
      },ownerKey,ownerLockToken)}
    catch(error){
      const rateLimitedReading=error?.status===429&&attempt.module==='reading'&&typeof attempt.metadata?.readingAttemptId==='string'
        &&attempt.metadata.readingAttemptId.startsWith('reading-full-');
      if(error&&error.status>=400&&error.status<500&&error.status!==401&&error.status!==403
      &&error.code!=='OWNER_CHANGED'&&!rateLimitedReading)return withGrammarQueueLock(function(){
        if(!ownerAuthorityMatches(ownerKey,expectedGeneration))return{stop:true,ownerConflict:true};
        removeModuleAttempt(attempt.id,ownerKey);return{discarded:true,code:error.code||'MODULE_ATTEMPT_REJECTED'}
      },ownerKey,ownerLockToken);
      return{stop:true,ownerConflict:error&&error.code==='OWNER_CHANGED',code:error&&error.code||'NETWORK_ERROR'}}
  }
  function ownerLockTokenMatches(token,ownerKey,expectedGeneration){
    return incarnation.tokenMatches(token,ownerKey)&&ownerAuthorityMatches(ownerKey,expectedGeneration)}
  async function flushModuleAttempts(ownerKey=owner,targetAttemptId=null,expectedGeneration=ownerAuthGeneration,ownerLockToken=null,onlyIds=null){
    const targeted=typeof targetAttemptId==='string'&&Boolean(targetAttemptId);
    const retryResult=function(code='NETWORK_ERROR'){return targeted?{status:'queued_retry',code:code}:false};
    if(!ownerKey||isOwnerDeleted(ownerKey)||!ownerAuthorityMatches(ownerKey,expectedGeneration))return targeted?{status:'owner_conflict',code:'OWNER_CHANGED'}:false;
    if(typeof navigator!=='undefined'&&navigator.onLine===false)return retryResult();
    const attempts=await withGrammarQueueLock(function(){return ownerAuthorityMatches(ownerKey,expectedGeneration)
      ?clone(ownerAttempts(readAttemptStore(),ownerKey).filter(function(item){return attemptGeneration(item)===expectedGeneration
        &&(!onlyIds||onlyIds.has(item.id))})):[]},ownerKey,ownerLockToken);
    if(!Array.isArray(attempts)||!attempts.length)return retryResult();
    let sent=false,targetResult=null;
    for(const attempt of attempts){
      const result=await sendModuleAttempt(attempt,ownerKey,expectedGeneration,ownerLockToken);
      if(result&&result.sent){sent=true;if(attempt.id===targetAttemptId)targetResult={status:'delivered',code:null};continue}
      if(result&&result.discarded){if(attempt.id===targetAttemptId)targetResult={status:'terminal_rejected',code:result.code};continue}
      if(result&&result.deferred){if(attempt.id===targetAttemptId)targetResult=retryResult(result.code);continue}
      if(attempt.id===targetAttemptId)targetResult=result&&result.ownerConflict?{status:'owner_conflict',code:'OWNER_CHANGED'}:{status:'queued_retry',code:result&&result.code||'NETWORK_ERROR'};
      break
    }
    return targeted?targetResult||{status:'queued_retry',code:'NETWORK_ERROR'}:sent
  }
  async function flushReadingSection(ids,guard={}){
    const ownerKey=normalizedOwner(guard.owner),expectedGeneration=guard.ownerGeneration;
    if(!ownerAuthorityMatches(ownerKey,expectedGeneration)||!Array.isArray(ids)||ids.length!==2
      ||ids[0]===ids[1]||ids.some(id=>typeof id!=='string'||!id))return false;
    return flushModuleAttempts(ownerKey,null,expectedGeneration,null,new Set(ids))
  }
  function queueReadingFullSubmission(attempts,guard={}){
    const ownerKey=normalizedOwner(guard.owner),expectedGeneration=guard.ownerGeneration;
    if(!ownerAuthorityMatches(ownerKey,expectedGeneration))return Promise.resolve(readingSectionQueueError('OWNER_CHANGED'));
    const id=attempts?.[0]?.metadata?.readingAttemptId;
    if(!Array.isArray(attempts)||attempts.length!==2||typeof id!=='string'||!/^reading-full-[A-Za-z0-9._:-]{1,140}$/u.test(id)
      ||attempts[0]?.activity!=='reading_headings'||attempts[1]?.activity!=='reading_detail'
      ||attempts[0]?.id===attempts[1]?.id||attempts.some(row=>row?.module!=='reading'||row?.metadata?.readingAttemptId!==id)){
      return Promise.resolve(readingSectionQueueError('MODULE_ATTEMPT_INVALID'))
    }
    const entry=moduleAttemptQueueEntry({id,attempts},expectedGeneration);
    if(!entry)return Promise.resolve(readingSectionQueueError('MODULE_ATTEMPT_INVALID'));
    return withGrammarQueueLock(function(){
      if(!ownerAuthorityMatches(ownerKey,expectedGeneration))return readingSectionQueueError('OWNER_CHANGED');
      const store=readAttemptStore(READING_FULL_STORAGE_KEY),pending=ownerAttempts(store,ownerKey);
      const existing=pending.find(item=>item?.id===id);
      if(existing){
        if(attemptGeneration(existing)!==expectedGeneration)return readingSectionQueueError('OWNER_CHANGED');
        return{queued:true,localConflict:!canonicalEqual(existing.attempts,entry.attempts)}
      }
      if(availableModuleAttemptSlots(ownerKey)<2)return readingSectionQueueError('MODULE_ATTEMPT_QUEUE_FULL');
      store.owners[ownerKey]=[...pending,entry];
      return writeAttemptStore(store,READING_FULL_STORAGE_KEY)?{queued:true}:readingSectionQueueError('MODULE_ATTEMPT_QUEUE_WRITE_FAILED')
    },ownerKey)
  }
  function readingFullOwnerConflict(){return{status:'owner_conflict',code:'OWNER_CHANGED'}}
  function readingFullRetry(code='NETWORK_ERROR'){return{status:'queued_retry',code}}
  function readingFullConfirmed(receipt){return{status:'confirmed',receipt}}
  function readingFullEntry(id,ownerKey,expectedGeneration){
    return ownerAttempts(readAttemptStore(READING_FULL_STORAGE_KEY),ownerKey).find(item=>item?.id===id&&attemptGeneration(item)===expectedGeneration)
  }
  function validReadingFullReceipt(receipt,id){
    const work=receipt?.work,progress=receipt?.readingFullProgress;
    return work?.attemptId===id&&Array.isArray(work.sets)&&work.sets.length===3&&typeof receipt.incomplete==='boolean'
      &&typeof receipt.duplicate==='boolean'&&typeof receipt.conflict==='boolean'&&progress?.version===1
      &&Number.isSafeInteger(progress.completedSections)&&progress.completedSections>=0
  }
  async function sendReadingFullSubmission(entry,ownerKey,expectedGeneration){
    let receipt;
    try{
      receipt=await EasyBoostApi.post('/api/v1/reading/full-submissions',{attempts:entry.attempts},{'X-EasyBoost-Expected-Owner':ownerKey});
    }catch(error){
      if(!ownerAuthorityMatches(ownerKey,expectedGeneration)||error?.code==='OWNER_CHANGED'||error?.status===401)return readingFullOwnerConflict();
      return readingFullRetry(error?.status===404?'READING_FULL_COMMIT_UNAVAILABLE':error?.code)
    }
    if(!ownerAuthorityMatches(ownerKey,expectedGeneration)||EasyBoostApi.responseOwner?.(receipt)!==ownerKey)return readingFullOwnerConflict();
    if(!validReadingFullReceipt(receipt,entry.id)||JSON.stringify(receipt).length>MAX_READING_RECEIPT_BYTES){
      return readingFullRetry('READING_FULL_RECEIPT_INVALID')
    }
    const result=await withGrammarQueueLock(function(){
      if(!ownerAuthorityMatches(ownerKey,expectedGeneration))return readingFullOwnerConflict();
      const store=readAttemptStore(READING_FULL_STORAGE_KEY),pending=ownerAttempts(store,ownerKey);
      const index=pending.findIndex(item=>item?.id===entry.id&&attemptGeneration(item)===expectedGeneration);
      if(index<0)return readingFullConfirmed(receipt);
      const current=pending[index];
      if(current.receipt)return readingFullConfirmed(current.receipt);
      pending[index]={...current,receipt};
      return writeAttemptStore(store,READING_FULL_STORAGE_KEY)?readingFullConfirmed(receipt):readingFullRetry('MODULE_ATTEMPT_QUEUE_WRITE_FAILED')
    },ownerKey);
    return result?.status?result:readingFullRetry(result?.code)
  }
  async function flushReadingFullSubmission(id,guard={}){
    const ownerKey=normalizedOwner(guard.owner),expectedGeneration=guard.ownerGeneration;
    if(!ownerAuthorityMatches(ownerKey,expectedGeneration))return readingFullOwnerConflict();
    const entry=readingFullEntry(id,ownerKey,expectedGeneration);
    if(!entry)return{status:'not_staged',code:'READING_FULL_NOT_STAGED'};
    if(entry.receipt)return readingFullConfirmed(entry.receipt);
    if(typeof navigator!=='undefined'&&navigator.onLine===false)return readingFullRetry();
    if(global.__sub?.username!==ownerKey||global.__sub?.capabilities?.readingFullCommit!==true){
      return readingFullRetry('READING_FULL_COMMIT_UNAVAILABLE')
    }
    const key=JSON.stringify([ownerKey,expectedGeneration,id]);
    if(sendingReadingFull.has(key))return sendingReadingFull.get(key);
    const pending=sendReadingFullSubmission(entry,ownerKey,expectedGeneration).finally(()=>sendingReadingFull.delete(key));
    sendingReadingFull.set(key,pending);
    return pending
  }
  async function flushQueuedReadingFull(ownerKey,expectedGeneration){
    const queued=ownerAttempts(readAttemptStore(READING_FULL_STORAGE_KEY),ownerKey)
      .filter(item=>item&&!item.receipt&&attemptGeneration(item)===expectedGeneration);
    let confirmed=false;
    for(const entry of queued){
      const result=await flushReadingFullSubmission(entry.id,{owner:ownerKey,ownerGeneration:expectedGeneration});
      if(result.status==='confirmed')confirmed=true;
      else if(result.status==='owner_conflict'||result.code==='READING_FULL_COMMIT_UNAVAILABLE'||result.code==='NETWORK_ERROR')break;
    }
    return confirmed
  }
  async function ackReadingFullSubmission(id,guard={}){
    const ownerKey=normalizedOwner(guard.owner),expectedGeneration=guard.ownerGeneration;
    if(!ownerAuthorityMatches(ownerKey,expectedGeneration))return false;
    const cleared=await withGrammarQueueLock(function(){
      if(!ownerAuthorityMatches(ownerKey,expectedGeneration))return false;
      const store=readAttemptStore(READING_FULL_STORAGE_KEY),pending=ownerAttempts(store,ownerKey);
      const index=pending.findIndex(item=>item?.id===id&&attemptGeneration(item)===expectedGeneration);
      if(index<0)return true;
      if(!pending[index].receipt)return false;
      pending.splice(index,1);
      if(!pending.length)delete store.owners[ownerKey];
      return writeAttemptStore(store,READING_FULL_STORAGE_KEY)
    },ownerKey);
    return cleared===true
  }
  function grammarQueueError(code,message){return{queued:false,code:code,message:message}}
  function deliverGrammarMasterySync(update){
    if(!update||typeof update.owner!=='string'||!Number.isSafeInteger(update.ownerGeneration)||!Array.isArray(update.records))return;
    const authority=ownerAuthSnapshot(update.owner);
    if(authority.deleted||authority.ownerGeneration!==update.ownerGeneration
      ||update.owner===owner&&update.ownerGeneration!==ownerAuthGeneration)return;
    grammarSyncListeners.forEach(function(listener){try{listener(clone(update))}catch(_){}})
  }
  function deliverOwnerDeleted(update){
    ownerDeletedListeners.forEach(function(listener){try{listener(clone(update))}catch(_){}})
  }
  function receiveSyncMessage(update){
    if(update&&update.type==='owner_deleted'&&typeof update.owner==='string'){
      void withGrammarQueueLock(async function(token){const before=ownerAuthSnapshot(update.owner).ownerGeneration;
        const observed=observeOwnerDeleted(update);
        deliverOwnerDeleted(update);
        if(observed){await purgeOwnerLocalData(update.owner,Math.max(0,Number(update.ownerGeneration)-1||before),token);if(owner===update.owner)baseline={}}
        return true
      },update.owner);
      return
    }
    if(update&&update.type==='owner_revived'&&typeof update.owner==='string')return;
    deliverGrammarMasterySync(update)
  }
  function ensureGrammarSyncChannel(){
    if(grammarSyncChannel||typeof global.BroadcastChannel!=='function')return grammarSyncChannel;
    try{grammarSyncChannel=new global.BroadcastChannel(GRAMMAR_SYNC_CHANNEL);grammarSyncChannel.onmessage=function(message){receiveSyncMessage(message&&message.data)}}catch(_){grammarSyncChannel=null}
    return grammarSyncChannel
  }
  function onGrammarMasterySync(listener){
    if(typeof listener!=='function')return function(){};
    grammarSyncListeners.add(listener);ensureGrammarSyncChannel();
    return function(){grammarSyncListeners.delete(listener)}
  }
  function onOwnerDeleted(listener){
    if(typeof listener!=='function')return function(){};
    ownerDeletedListeners.add(listener);ensureGrammarSyncChannel();
    return function(){ownerDeletedListeners.delete(listener)}
  }
  function grammarMasteryResultForEntry(entry,results){
    const eventId=entry&&entry.event&&entry.event.id,topicId=Number(entry&&entry.topicId);
    const matches=(results||[]).filter(function(result){return result&&result.eventId===eventId});
    return matches.find(function(result){return Number(result.topicId)===topicId})
      ||(!grammarMasteryEntryExpandsTopics(entry)?matches.find(function(result){return result.topicId==null}):null)
  }
  function grammarMasteryEntryExpandsTopics(entry){
    return Array.isArray(entry&&entry.event&&entry.event.session&&entry.event.session.topicExpectations)
  }
  function grammarMasteryResultTopicAllowed(entry,topicId){
    const expectations=entry&&entry.event&&entry.event.session&&entry.event.session.topicExpectations;
    if(!Array.isArray(expectations))return topicId===Number(entry&&entry.topicId);
    return expectations.some(function(expectation){return Number(expectation&&expectation.topicId)===topicId})
  }
  function publishGrammarMasterySync(ownerKey,expectedGeneration,entries,results){
    if(isOwnerDeleted(ownerKey)||!ownerAuthorityMatches(ownerKey,expectedGeneration))return;
    const entriesById=new Map(entries.map(function(entry){return[entry&&entry.event&&entry.event.id,entry]})),seen=new Set(),records=[];
    for(const result of results||[]){
      const entry=entriesById.get(result&&result.eventId),resultTopicId=result&&result.topicId==null?NaN:Number(result.topicId);
      const topicId=Number.isInteger(resultTopicId)?resultTopicId:Number(entry&&entry.topicId);
      const identity=`${result&&result.eventId}:${topicId}`;
      if(!entry||result.topicId==null&&grammarMasteryEntryExpandsTopics(entry)||!Number.isInteger(topicId)||!grammarMasteryResultTopicAllowed(entry,topicId)||seen.has(identity)||!(result.applied||result.replay||result.conflict)||!result.record)continue;
      seen.add(identity);records.push({topicId:topicId,record:result.record})
    }
    if(!records.length)return;
    const update={owner:ownerKey,ownerGeneration:expectedGeneration,records:records};deliverGrammarMasterySync(update);
    try{ensureGrammarSyncChannel()?.postMessage(clone(update))}catch(_){}
  }
  function publishOwnerDeleted(ownerKey,tombstone){
    const update={type:'owner_deleted',owner:ownerKey,ownerGeneration:tombstone.ownerGeneration,globalGeneration:tombstone.globalGeneration};
    deliverOwnerDeleted(update);
    try{ensureGrammarSyncChannel()?.postMessage(clone(update))}catch(_){}
  }
  function publishOwnerRevived(ownerKey,snapshot){
    const update={type:'owner_revived',owner:ownerKey,ownerGeneration:snapshot.ownerGeneration,globalGeneration:snapshot.globalGeneration};
    try{ensureGrammarSyncChannel()?.postMessage(clone(update))}catch(_){}
  }
  function withGrammarQueueLock(action,lockOwner=owner,existingToken=null){
    const deepOwner=normalizedOwner(lockOwner)||'unbound';
    return incarnation.withOwnerLock(deepOwner,action,existingToken).then(function(result){return result==null
      ?grammarQueueError('GRAMMAR_MASTERY_QUEUE_LOCK_UNAVAILABLE','Safe local persistence is unavailable in this browser.')
      :result});
  }
  function withOwnerIncarnationLock(guard,action){const ownerKey=normalizedOwner(guard&&guard.owner),expectedGeneration=Number(guard&&guard.ownerGeneration);
    if(!ownerKey||!Number.isSafeInteger(expectedGeneration)||typeof action!=='function')return Promise.resolve(grammarQueueError('GRAMMAR_MASTERY_OWNER_CHANGED','Аккаунт изменился.'));
    return withGrammarQueueLock(async function(token){
      if(!ownerAuthorityMatches(ownerKey,expectedGeneration))return grammarQueueError('GRAMMAR_MASTERY_OWNER_CHANGED','Аккаунт изменился.');
      return action(token)
    },ownerKey)
  }
  function withDurableOwnerIncarnationLock(guard,action){const ownerKey=normalizedOwner(guard&&guard.owner),expectedGeneration=Number(guard&&guard.ownerGeneration);
    if(!ownerKey||!Number.isSafeInteger(expectedGeneration)||typeof action!=='function')return Promise.resolve(grammarQueueError('GRAMMAR_MASTERY_OWNER_CHANGED','Аккаунт изменился.'));
    return withGrammarQueueLock(async function(token){const authority=ownerAuthSnapshot(ownerKey);
      if(authority.deleted||authority.ownerGeneration!==expectedGeneration)return grammarQueueError('GRAMMAR_MASTERY_OWNER_CHANGED','Аккаунт изменился.');
      return action(token)
    },ownerKey)
  }
  function queueGrammarMasteryBatch(ownerKey,expectedGeneration,entries){
    if(isOwnerDeleted(ownerKey))return grammarQueueError('GRAMMAR_MASTERY_OWNER_DELETED','Аккаунт удалён. Результат нельзя сохранить.');
    if(!ownerAuthorityMatches(ownerKey,expectedGeneration))return grammarQueueError('GRAMMAR_MASTERY_OWNER_CHANGED','Аккаунт изменился. Войдите снова перед сохранением результата.');
    if(!ownerKey||!Array.isArray(entries)||!entries.length||entries.length>MAX_PENDING_GRAMMAR_EVENTS)return grammarQueueError('GRAMMAR_MASTERY_EVENT_INVALID','Некорректный результат тренировки.');
    let candidates;try{candidates=clone(entries)}catch(_){return grammarQueueError('GRAMMAR_MASTERY_EVENT_INVALID','Некорректный результат тренировки.')}
    if(candidates.some(function(item){return !Number.isInteger(Number(item&&item.topicId))||!item.event||typeof item.event.id!=='string'||!item.event.id}))return grammarQueueError('GRAMMAR_MASTERY_EVENT_INVALID','Некорректный результат тренировки.');
    const store=readGrammarEventStore();
    let batches=ownerGrammarBatches(store,ownerKey);
    const events=batches.flatMap(function(batch){return batch.events});
    const existingIds=new Set(events.map(function(item){return item.event.id}));
    const requestedIds=new Set(candidates.map(function(item){return item.event.id}));
    if(requestedIds.size!==candidates.length)return grammarQueueError('GRAMMAR_MASTERY_EVENT_INVALID','Некорректный результат тренировки.');
    const duplicateBatch=batches.find(function(batch){return batch.events.length===candidates.length
      &&candidates.every(function(item){return batch.events.some(function(existing){return existing.event.id===item.event.id})})});
    if(duplicateBatch){
      const exact=candidates.every(function(item){return duplicateBatch.events.some(function(existing){return Number(existing.topicId)===Number(item.topicId)&&existing.event.id===item.event.id&&canonicalEqual(existing.event,item.event)})});
      return exact?{queued:true,duplicate:true,batchId:duplicateBatch.id}:grammarQueueError('GRAMMAR_MASTERY_EVENT_CONFLICT','Этот результат уже ожидает синхронизации с другим содержимым.')
    }
    const blockedTopics=new Set(events.filter(function(item){return Number.isInteger(item&&item._conflictRevision)})
      .map(function(item){return Number(item.topicId)}));
    if(candidates.some(function(item){return blockedTopics.has(Number(item.topicId))}))return grammarQueueError('GRAMMAR_MASTERY_EVENT_CONFLICT','Previous evidence for this topic is still unresolved.');
    const retryableCount=events.filter(function(item){return !Number.isInteger(item&&item._conflictRevision)}).length;
    if(retryableCount+candidates.length>MAX_PENDING_GRAMMAR_EVENTS)return grammarQueueError('GRAMMAR_MASTERY_QUEUE_FULL','Подключитесь для синхронизации: очередь результатов заполнена.');
    if(candidates.some(function(item){return existingIds.has(item.event.id)}))return grammarQueueError('GRAMMAR_MASTERY_EVENT_INVALID','Некорректный результат тренировки.');
    const batchId=candidates[0].event.id;
    batches.push({id:batchId,events:candidates});
    if(isOwnerDeleted(ownerKey))return grammarQueueError('GRAMMAR_MASTERY_OWNER_DELETED','Аккаунт удалён. Результат нельзя сохранить.');
    if(!ownerAuthorityMatches(ownerKey,expectedGeneration))return grammarQueueError('GRAMMAR_MASTERY_OWNER_CHANGED','Аккаунт изменился. Войдите снова перед сохранением результата.');
    store.owners[ownerKey]={ownerGeneration:expectedGeneration,batches:batches};
    return writeGrammarEventStore(store)?{queued:true,batchId:batchId}:{...grammarQueueError('GRAMMAR_MASTERY_QUEUE_WRITE_FAILED','Не удалось безопасно сохранить результат.')}
  }
  function coalesceGrammarConflictMarkers(batches){
    return batches.filter(function(batch){return batch.events.length})
  }
  function replaceGrammarMasteryBatch(ownerKey,expectedGeneration,batchId,events){
    if(isOwnerDeleted(ownerKey)||!durableOwnerAuthorityMatches(ownerKey,expectedGeneration))return false;
    const store=readGrammarEventStore(),batches=ownerGrammarBatches(store,ownerKey),index=batches.findIndex(function(batch){return batch.id===batchId});
    if(index<0)return false;
    if(events.length)batches[index]={id:batchId,events:events};else batches.splice(index,1);
    const coalesced=coalesceGrammarConflictMarkers(batches);
    if(!durableOwnerAuthorityMatches(ownerKey,expectedGeneration))return false;
    if(coalesced.length)store.owners[ownerKey]={ownerGeneration:expectedGeneration,batches:coalesced};else delete store.owners[ownerKey];return writeGrammarEventStore(store)
  }
  async function flushGrammarMasteryEventsUnlocked(ownerKey,targetBatchId=null,expectedGeneration=ownerAuthGeneration){
      const batches=await withGrammarQueueLock(function(){return ownerAuthorityMatches(ownerKey,expectedGeneration)
        ?clone(ownerGrammarBatches(readGrammarEventStore(),ownerKey)):[]},ownerKey);
      if(!Array.isArray(batches)||!batches.length||isOwnerDeleted(ownerKey)||!ownerAuthorityMatches(ownerKey,expectedGeneration))return false;
      let last=false,target=false;const blockedTopics=new Set();
      for(const batch of batches){
        if(isOwnerDeleted(ownerKey)||!ownerAuthorityMatches(ownerKey,expectedGeneration))break;
        const blocked=batch.events.filter(function(item){return Number.isInteger(item&&item._conflictRevision)});
        blocked.forEach(function(item){blockedTopics.add(Number(item.topicId))});
        let events=batch.events.filter(function(item){return !Number.isInteger(item&&item._conflictRevision)
          &&!blockedTopics.has(Number(item.topicId))});
        if(!events.length)continue;
        for(let attempt=0;attempt<2&&events.length;attempt++){
          try{
            last=await EasyBoostApi.post('/api/v1/grammar/mastery-events/batch',{owner:ownerKey,batchId:batch.id,events:events},true);
            if(batch.id===targetBatchId)target=last;
            if(isOwnerDeleted(ownerKey)||!durableOwnerAuthorityMatches(ownerKey,expectedGeneration))return false;
            const update=await withGrammarQueueLock(function(){
              if(!durableOwnerAuthorityMatches(ownerKey,expectedGeneration))return null;
              const results=last&&last.results||[],knownIds=[],remaining=blocked.slice();
              for(const item of events){
                const result=grammarMasteryResultForEntry(item,results);
                if(result)knownIds.push(item.event.id);
                if(result&&(result.applied||result.replay))continue;
                const conflictRevision=Number(result&&result.record&&result.record.masteryRevision);
                remaining.push(result&&result.conflict&&Number.isInteger(conflictRevision)
                  ?{...item,_conflictRevision:conflictRevision}:item);
                if(result&&result.conflict&&Number.isInteger(conflictRevision))blockedTopics.add(Number(item.topicId))
              }
              if(!replaceGrammarMasteryBatch(ownerKey,expectedGeneration,batch.id,remaining))return null;
              publishGrammarMasterySync(ownerKey,expectedGeneration,events,results);
              return{remaining:remaining,knownIds:knownIds}
            },ownerKey);
            if(!update||!Array.isArray(update.remaining))break;
            const remaining=update.remaining,knownIds=new Set(update.knownIds||[]);
            events=remaining.filter(function(item){return !Number.isInteger(item&&item._conflictRevision)});
            if(!ownerAuthorityMatches(ownerKey,expectedGeneration))break;
            if(!events.length||!events.every(function(item){return !knownIds.has(item.event.id)}))break
          }catch(error){
            if(error&&error.code==='GRAMMAR_MASTERY_OWNER_CHANGED')return grammarQueueError('GRAMMAR_MASTERY_OWNER_CHANGED','Аккаунт изменился. Войдите снова и повторите синхронизацию.');
            return false
          }
        }
      }
      return targetBatchId?target:last
  }
  async function flushGrammarMasteryEvents(ownerKey=owner,expectedGeneration=ownerAuthGeneration){
    if(!ownerKey||isOwnerDeleted(ownerKey)||!ownerAuthorityMatches(ownerKey,expectedGeneration)||typeof navigator!=='undefined'&&navigator.onLine===false)return false;
    return flushGrammarMasteryEventsUnlocked(ownerKey,null,expectedGeneration)
  }
  function flushSharedQueues(ownerKey,expectedGeneration){
    if(!ownerAuthorityMatches(ownerKey,expectedGeneration)||global.navigator?.onLine===false)return false;
    if(flushingByOwner.has(ownerKey))return flushingByOwner.get(ownerKey);
    const pending=readPending(ownerKey);
    const modules=synchronizedModules((pendingMatchesOwner(pending,ownerKey)&&pending.modules)||{});
    const hasModules=Boolean(modules&&Object.keys(modules).length);
    const hasAttempts=ownerAttempts(readAttemptStore(),ownerKey).some(function(item){return attemptGeneration(item)===expectedGeneration});
    const hasReadingFull=ownerAttempts(readAttemptStore(READING_FULL_STORAGE_KEY),ownerKey).some(item=>item&&!item.receipt&&attemptGeneration(item)===expectedGeneration);
    const hasGrammarEvents=Boolean(ownerGrammarBatches(readGrammarEventStore(),ownerKey).length);
    if(!hasModules&&!hasAttempts&&!hasGrammarEvents&&!hasReadingFull)return false;
    const current=Promise.all([
      hasModules?sendModules(ownerKey,expectedGeneration).catch(function(){return false}):false,
      hasAttempts?flushModuleAttempts(ownerKey,null,expectedGeneration):false,
      hasGrammarEvents?flushGrammarMasteryEvents(ownerKey,expectedGeneration):false,
      hasReadingFull?flushQueuedReadingFull(ownerKey,expectedGeneration):false,
    ]).then(function(results){return results.some(function(result){
      return result===true||Boolean(result&&Array.isArray(result.results)&&result.results.some(function(item){return item&&(item.applied||item.replay)}))
    })}).finally(function(){
      if(flushingByOwner.get(ownerKey)===current)flushingByOwner.delete(ownerKey)
    });
    flushingByOwner.set(ownerKey,current);
    return current;
  }
  function configureListeningHandoff(handoff){listeningHandoff=handoff}
  function handoffListening(ownerBinding){
    const store=global.EasyBoostStore;
    if(!listeningHandoff||!store?.readListeningWorkflow(ownerBinding)?.pending.length)return null;
    const key=JSON.stringify(ownerBinding);
    if(!handingOffListening.has(key)){
      const current=listeningHandoff(ownerBinding,store).catch(()=>false).finally(()=>handingOffListening.delete(key));
      handingOffListening.set(key,current);
    }
    return handingOffListening.get(key);
  }
  async function flush(){
    const binding=currentOwnerBinding();if(!binding)return false;
    const {username,generation}=binding;
    const listening=handoffListening(binding);
    if(!listening)return flushSharedQueues(username,generation);
    const staged=await listening;
    // A flush already in flight may have read the queue before Listening handed off.
    if(staged)await flushingByOwner.get(username);
    const synced=await flushSharedQueues(username,generation);
    // A full shared queue can reject a handoff. Allow another pass once sending frees space.
    if(synced&&global.navigator?.onLine!==false){
      const retry=handoffListening(binding);
      if(retry&&await retry)await flushSharedQueues(username,generation);
    }
    return synced;
  }
  async function queueProgress(progress,options={}){
    const ownerKey=owner,expectedGeneration=ownerAuthGeneration;
    if(Object.hasOwn(options,'ownerBinding')&&(options.ownerBinding?.username!==ownerKey
      ||options.ownerBinding?.generation!==expectedGeneration||!ownerAuthorityMatches(ownerKey,expectedGeneration)))return false;
    const modules=changedModules(progress);
    // Workflows that retire a local draft or outbox require the absolute state to be durable.
    for(const key of ['srs','vocabularyHistory','wordLookups','readingPilot','personalWords','personalWordTombstones','wstatus',
      'lis','lisExam','listeningPilotHistory']){
      if(Array.isArray(options.forceModules)&&options.forceModules.includes(key)&&Object.hasOwn(progress||{},key))modules[key]=clone(progress[key]);
    }
    if(!Object.keys(modules).length)return false;
    return withGrammarQueueLock(function(){return ownerAuthorityMatches(ownerKey,expectedGeneration)?queueModules(modules,ownerKey):false},
      ownerKey,options.ownerLockToken)
  }
  async function saveProgress(progress){
    const modules=changedModules(progress),hasChanges=Object.keys(modules).length>0;
    if(!hasChanges&&!Object.keys(pendingModules()).length)return true;
    const ownerKey=owner,expectedGeneration=ownerAuthGeneration;
    const queued=await withGrammarQueueLock(function(){
      if(!ownerAuthorityMatches(ownerKey,expectedGeneration)||(hasChanges&&queueModules(modules,ownerKey)!==true))return false;
      return true
    },ownerKey);
    if(queued!==true||typeof navigator!=='undefined'&&navigator.onLine===false)return false;
    return sendModules(ownerKey,expectedGeneration).catch(function(){return false})
  }
  async function saveModuleAttempt(attempt,guard={}){
    const ownerKey=owner,guarded=Object.hasOwn(guard,'owner');
    const expectedGeneration=guarded?guard.ownerGeneration:ownerAuthGeneration;
    const ownerConflict=function(){return guarded?{status:'owner_conflict',code:'OWNER_CHANGED'}:false};
    if(guarded&&(guard.owner!==ownerKey||!ownerAuthorityMatches(ownerKey,expectedGeneration)))return ownerConflict();
    const held=ownerLockTokenMatches(guard&&guard.ownerLockToken,ownerKey,expectedGeneration);
    const queued=held?(ownerAuthorityMatches(ownerKey,expectedGeneration)?queueModuleAttempt(attempt,ownerKey,expectedGeneration):ownerConflict())
      :await withGrammarQueueLock(function(){return ownerAuthorityMatches(ownerKey,expectedGeneration)?queueModuleAttempt(attempt,ownerKey,expectedGeneration):ownerConflict()},ownerKey);
    if(queued!==true){
      if(guarded&&queued&&queued.code==='GRAMMAR_MASTERY_QUEUE_LOCK_UNAVAILABLE')return{status:'queued_retry',code:queued.code};
      return queued&&queued.status?queued:ownerConflict()
    }
    if(typeof navigator!=='undefined'&&navigator.onLine===false)return guarded?{status:'queued_retry',code:'NETWORK_ERROR'}:false;
    return flushModuleAttempts(ownerKey,attempt&&attempt.id,expectedGeneration,held?guard.ownerLockToken:null)
  }
  async function saveGrammarMasteryEvents(entries){
    const ownerKey=owner,expectedGeneration=ownerAuthGeneration;
    const queued=await withGrammarQueueLock(function(){
      const queued=queueGrammarMasteryBatch(ownerKey,expectedGeneration,entries);
      return queued||false
    },ownerKey);
    if(!queued||queued.queued!==true)return queued||false;
    if(typeof navigator!=='undefined'&&navigator.onLine===false)return false;
    const result=await flushGrammarMasteryEventsUnlocked(ownerKey,queued.batchId,expectedGeneration);
    return ownerAuthorityMatches(ownerKey,expectedGeneration)?result:false
  }
  function saveGrammarMasteryEvent(topicId,event){return saveGrammarMasteryEvents([{topicId:Number(topicId),event:event}])}
  function setBaseline(progress){baseline=clone(progress||{});return flush()}

  if(typeof window!=='undefined')window.addEventListener('online',flush);
  function pendingModules(){
    const pending=readPending();
    return projectListeningModules(synchronizedModules((pendingMatchesOwner(pending)&&pending.modules)||{}),owner,ownerAuthGeneration)
  }
  function pendingModuleAttempts(){return clone(ownerAttempts(readAttemptStore()).filter(function(item){return attemptGeneration(item)===ownerAuthGeneration}).map(publicAttempt))}
  function pendingReadingFullSubmissions(){return clone(ownerAttempts(readAttemptStore(READING_FULL_STORAGE_KEY))
    .filter(item=>item&&attemptGeneration(item)===ownerAuthGeneration).map(publicAttempt))}
  function pendingGrammarMasteryEvents(){return clone(ownerGrammarEvents(readGrammarEventStore()))}
  function canQueueGrammarMasteryEvent(required=1){
    const slots=Math.max(1,Math.min(MAX_PENDING_GRAMMAR_EVENTS,Math.floor(Number(required)||1)));
    const retryable=ownerGrammarEvents(readGrammarEventStore()).filter(function(item){return !Number.isInteger(item&&item._conflictRevision)});
    return Boolean(owner)&&!isOwnerDeleted(owner)&&ownerAuthorityCurrent(owner)&&retryable.length+slots<=MAX_PENDING_GRAMMAR_EVENTS
  }
  global.EasyBoostSync=Object.freeze({
    queueProgress:queueProgress,saveProgress:saveProgress,saveModuleAttempt:saveModuleAttempt,queueReadingSection,flushReadingSection,saveGrammarMasteryEvent:saveGrammarMasteryEvent,saveGrammarMasteryEvents:saveGrammarMasteryEvents,setBaseline:setBaseline,setOwner:setOwner,confirmOwner:confirmOwner,adoptOwner:adoptOwner,clearOwner:clearOwner,deleteOwner:deleteOwner,isOwnerDeleted:isOwnerDeleted,ownerAuthSnapshot:ownerAuthSnapshot,ownerBoundGeneration:ownerBoundGeneration,currentOwnerBinding:currentOwnerBinding,withOwnerIncarnationLock:withOwnerIncarnationLock,withDurableOwnerIncarnationLock:withDurableOwnerIncarnationLock,
    queueReadingFullSubmission,flushReadingFullSubmission,ackReadingFullSubmission,pendingReadingFullSubmissions,availableModuleAttemptSlots,
    flush:flush,configureListeningHandoff,pendingModules:pendingModules,pendingModuleAttempts:pendingModuleAttempts,pendingGrammarMasteryEvents:pendingGrammarMasteryEvents,canQueueGrammarMasteryEvent:canQueueGrammarMasteryEvent,onGrammarMasterySync:onGrammarMasterySync,onOwnerDeleted:onOwnerDeleted,
    hasPending:function(){return Object.keys(pendingModules()).length>0
      ||Boolean(global.EasyBoostStore?.readListeningWorkflow?.(currentOwnerBinding())?.pending.length)
      ||ownerAttempts(readAttemptStore()).some(function(item){return attemptGeneration(item)===ownerAuthGeneration})
      ||ownerAttempts(readAttemptStore(READING_FULL_STORAGE_KEY)).some(item=>item&&!item.receipt&&attemptGeneration(item)===ownerAuthGeneration)
      ||Boolean(ownerGrammarEvents(readGrammarEventStore()).length)},
  });
})(window);
