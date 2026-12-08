import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import vm from 'node:vm';
import {captureWritingContext,parkWritingRecovery,readWritingRecovery,writeWritingRecovery,readWritingTabSelection,writeWritingTabSelection,writingCompletionContextMatches,writingRecoveryKey} from '../public/writing-recovery.js';

const authority={username:'owner-a',generation:2};
const payload={taskType:'writing_37',taskId:'topic-a',answer:'Original unmodified answer'};
const runtime=()=>({owner:'owner-a',ownerGeneration:2,active:{module:'writing',sessionId:'session-a',blockId:'block-a',activityId:'writing_37',contentRef:'topic-a',executionClaim:'claim-a',expectedRevision:1,claimExpiresAt:Date.now()+600000,pending:null}});
function storage(){const map=new Map();return {map,getItem:key=>map.get(key)||null,setItem:(key,value)=>map.set(key,value)}}
function parked(before,context=null){return parkWritingRecovery(before,{record:{key:'key-a',payload,adaptiveContext:context},payload,draftKey:'draft-old',draft:'Edited current draft',detachedContext:context,nextDraft:{mode:'standalone',taskId:'topic-b',taskType:'writing_37',draftKey:'draft-new'}})}

test('recovery preserves separate submitted and edited texts with explicit original provenance',()=>{
  const local=storage(),before=readWritingRecovery(local,authority),context=captureWritingContext(runtime());
  const after=writeWritingRecovery(local,authority,parked(before,context),0),record=after.records[0];
  assert.equal(record.payload.answer,payload.answer);assert.equal(record.draft,'Edited current draft');assert.equal(record.adaptiveContext.executionClaim,'claim-a');
  assert.equal(after.selectedDraft.draftKey,'draft-new');assert.equal(after.revision,1);assert.deepEqual(readWritingRecovery(local,authority),after);
});

test('stale tab cannot replace a newer recovery ledger',()=>{
  const local=storage(),first=readWritingRecovery(local,authority),second=readWritingRecovery(local,authority);
  const after=writeWritingRecovery(local,authority,parked(first),0);
  assert.throws(()=>writeWritingRecovery(local,authority,parked(second),0),/WRITING_RECOVERY_STORAGE_UNAVAILABLE/);
  assert.deepEqual(readWritingRecovery(local,authority),after);
});

test('owner and incarnation are separate storage namespaces; foreign snapshot cannot be written',()=>{
  const local=storage(),first=writeWritingRecovery(local,authority,parked(readWritingRecovery(local,authority)),0);
  for(const other of [{username:'owner-b',generation:2},{username:'owner-a',generation:3}]){
    assert.notEqual(writingRecoveryKey(authority),writingRecoveryKey(other));assert.equal(readWritingRecovery(local,other).records.length,0);
    assert.throws(()=>writeWritingRecovery(local,other,first,0),/WRITING_RECOVERY_STORAGE_UNAVAILABLE/);
    assert.equal(local.getItem(writingRecoveryKey(other)),null);
  }
});

test('legacy unknown provenance stays unknown on subsequent park, and immutable payload cannot change',()=>{
  const local=storage(),first=parked(readWritingRecovery(local,authority));
  const again=parked(first,captureWritingContext(runtime()));assert.equal(again.records[0].adaptiveContext,null);
  assert.throws(()=>parkWritingRecovery(first,{record:{key:'key-a'},payload:{...payload,answer:'replacement'},draftKey:'draft-old',draft:'text'}),/WRITING_RECOVERY_STORAGE_UNAVAILABLE/);
});

test('bounded recovery capacity and storage error preserve the full prior ledger',()=>{
  const local=storage();let state=readWritingRecovery(local,authority);
  for(let i=0;i<32;i++)state=parkWritingRecovery(state,{record:{key:'key-'+i},payload,draftKey:'draft-'+i,draft:'Saved '+i});
  state=writeWritingRecovery(local,authority,state,0);const before=local.getItem(writingRecoveryKey(authority));
  assert.throws(()=>parkWritingRecovery(state,{record:{key:'extra'},payload,draftKey:'extra',draft:'extra'}),/WRITING_RECOVERY_STORAGE_UNAVAILABLE/);
  local.setItem=()=>{throw new Error('storage unavailable')};
  assert.throws(()=>writeWritingRecovery(local,authority,{...state,selectedDraft:null},state.revision));assert.equal(local.getItem(writingRecoveryKey(authority)),before);
});

test('completion requires matching owner, incarnation, session, block, claim, revision and unexpired lifetime',()=>{
  const current=runtime(),captured=captureWritingContext(current);
  assert(writingCompletionContextMatches(captured,current));
  for(const key of Object.keys(captured)){
    const changed={...captured,[key]:typeof captured[key]==='number'?captured[key]+1:captured[key]+'changed'};
    assert.equal(writingCompletionContextMatches(changed,current),false,key);
  }
  assert.equal(writingCompletionContextMatches(null,current),false);
  assert.equal(writingCompletionContextMatches(captured,current,captured.claimExpiresAt+1),false);
});

const runtimeSource=await fs.readFile(new URL('../public/adaptive-session-runtime.js',import.meta.url),'utf8');
const completeSource=runtimeSource.slice(runtimeSource.indexOf('async function completeAdaptiveServerAttemptUnlocked('),runtimeSource.indexOf('async function completeAdaptiveVoiceTutorRepeatUnlocked('));
test('actual runtime completion rejects missing or stale writing context without touching active state',async()=>{
  for(const variant of ['missing','different-owner','different-claim','expired','matching']){
    const current=runtime(),captured=captureWritingContext(current);if(variant==='different-owner')captured.owner='other';
    if(variant==='different-claim')captured.executionClaim='other';if(variant==='expired'){captured.claimExpiresAt=Date.now()-1;current.active.claimExpiresAt=captured.claimExpiresAt;}
    let writes=0,calls=0;
    const scope=vm.createContext({writingCompletionContextMatches,read:()=>current,requireWrite:state=>{writes++;return state},uuid:()=> 'new-key',navigator:{onLine:true},sendPending:async()=>{calls++;return {confirmed:true}}});
    vm.runInContext(completeSource,scope);
    const result=await scope.completeAdaptiveServerAttemptUnlocked('writing',23,null,state=>variant!=='missing'&&writingCompletionContextMatches(captured,state));
    assert.equal(calls,variant==='matching'?1:0,variant);assert.equal(writes,calls);
    if(variant!=='matching'){assert.equal(result,false);assert.equal(current.active.pending,null);}
  }
});

test('existing speaking completion keeps its unchanged call contract',async()=>{
  const current=runtime();current.active.module='speaking';let calls=0;
  const scope=vm.createContext({writingCompletionContextMatches,read:()=>current,requireWrite:state=>state,uuid:()=> 'new-key',navigator:{onLine:true},sendPending:async()=>{calls++;return true}});
  vm.runInContext(completeSource,scope);await scope.completeAdaptiveServerAttemptUnlocked('speaking',23);assert.equal(calls,1);
});

test('tab selections survive reload independently and reject another owner or incarnation',()=>{
  const first=storage(),second=storage(),selected={mode:'standalone',draftKey:'d37_123456789',taskType:'writing_37',taskId:'topic-b'};
  assert.equal(writeWritingTabSelection(first,authority,selected),true);
  assert.equal(writeWritingTabSelection(second,authority,{...selected,draftKey:'d37_987654321',taskId:'topic-a'}),true);
  assert.deepEqual(readWritingTabSelection(first,authority),selected);assert.equal(readWritingTabSelection(second,authority).taskId,'topic-a');
  assert.equal(readWritingTabSelection(first,{username:'owner-b',generation:2}),undefined);
  assert.equal(readWritingTabSelection(first,{username:'owner-a',generation:3}),undefined);
});
