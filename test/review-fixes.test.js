import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import {createFileRepository} from '../storage/file-repository.js';
import {calculateLearningRewards} from '../services/vocabulary-rewards.js';
import {hasCompletedOralRecording} from '../services/learning-reward-checks.js';
import {applyVocabularyOutcome,migrateVocabularyProgress,buildVocabularyModuleAttempt,
  mergePersonalVocabularyCard,normalizeVocabularyWord,personalVocabularyCardId} from '../public/vocabulary-domain.js';
import {moduleAttemptSchema} from '../validation/module-attempt.js';
import {lookupWikdict,lookupWikdictForm} from '../services/wikdict-lookup.js';
import {reviewedVocabularyContent} from '../public/vocabulary-reviewed-content.js';
import {enqueueWordProgress,readWordProgressOutbox,readWordRewardChecks} from '../public/word-progress-outbox.js';

test('school senses survive import and proper names do not capture lowercase inflections',()=>{
  assert.equal(reviewedVocabularyContent('constructor'),null);
  for(const [word,meaning] of [['box','коробка'],['mean','значить'],['kind','добрый'],['watch','часы']]){
    const entry=lookupWikdict(word);assert.ok(entry.tr.includes(meaning),word);
    assert.ok(entry.meanings.some(sense=>sense.translations.includes(meaning)),word);
  }
  assert.equal(lookupWikdict('windows'),null);
  assert.match(lookupWikdictForm('windows').tr,/window:.*окно/u);
  assert.match(lookupWikdict('Windows').tr,/Виндоуз/u);
  assert.doesNotMatch(lookupWikdict('hope').tr,/Надя/u);
  for(const word of ['hoped','hoping'])assert.match(lookupWikdictForm(word).tr,/hope:.*надеяться/u);
  for(const word of ['hopped','hopping'])assert.match(lookupWikdictForm(word).tr,/hop:/u);
});

test('assisted and alternative answers remain guided in the validated server summary',()=>{
  const attempt=buildVocabularyModuleAttempt([{word:'reliable',mode:'english_production',outcome:'correct',independentSuccess:false}],
    {id:'10000000-0000-4000-8000-000000000001'});
  assert.equal(attempt.score,0);assert.equal(attempt.metadata.objectiveCorrect,0);
  assert.equal(attempt.metadata.assistedCorrect,1);assert.equal(attempt.metadata.guidedAttempts,1);
  assert.equal(moduleAttemptSchema.safeParse(attempt).success,true);
});

test('a delayed dictionary acknowledgement cannot open over an active microphone',async()=>{
  const source=await fs.readFile(new URL('../public/screens/speaking.js',import.meta.url),'utf8');
  const start=source.indexOf('async function spLookupEnglish('),end=source.indexOf('function spHelpPrompt(',start);
  let settle,calls=0;const SP={phase:'prep',t:1,session:{id:'test-session'}};
  const context=vm.createContext({SP,apiPost:()=>new Promise(resolve=>{settle=resolve}),trWord:()=>{calls++},toast(){},apiMessage(){}});
  vm.runInContext(source.slice(start,end)+';this.lookup=spLookupEnglish',context);
  const pending=context.lookup('friend','');SP.phase='rec';settle();await pending;
  assert.equal(calls,0);
});

test('generic lookup clears a deletion marker and rolls back both fields on failed save',async()=>{
  const source=await fs.readFile(new URL('../public/app.js',import.meta.url),'utf8');
  const start=source.indexOf('async function wAddLookedUpWord(){'),end=source.indexOf('/* ===== PROGRESS / PROFILE',start);
  for(const canSave of [true,false]){
    const owner={username:'alice',generation:1},state={personalWords:[],personalWordTombstones:['personal:friend'],personalWordProjectionRevision:2};
    const context={S:state,readingDictionaryRequest:{word:'friend',origin:'vocabulary',context:'My friend',authority:owner,
        personalWordObservation:{readded:true,observedRevision:2}},
      currentOwnerBinding:()=>owner,readingDictionaryRequestCurrent:()=>true,
      saveDictionaryWordEdit(edit){return context.save({readingWordEdit:edit})},
      mergePersonalVocabularyCard,normalizeVocabularyWord,personalVocabularyCardId,
      save({readingWordEdit}){
        assert.equal(readingWordEdit.card.id,'personal:friend');
        assert.equal(readingWordEdit.readded,true);
        assert.equal(readingWordEdit.observedRevision,2);
        assert.equal(state.personalWords.length,0,'UI has not bypassed the journal by applying an absolute list');
        assert.deepEqual(state.personalWordTombstones,['personal:friend']);
        if(canSave){state.personalWords=[readingWordEdit.card];state.personalWordTombstones=[]}
        return canSave;
      },toast(){},closeReadingWordPopover(){},CustomEvent:class{},
      document:{dispatchEvent(){return true},getElementById(id){return{r_pop:{dataset:{lookupState:'online'}},r_tr:{textContent:'друг'},r_ipa:{textContent:''}}[id]}}};
    await vm.runInNewContext(source.slice(start,end)+';wAddLookedUpWord()',context);
    assert.equal(state.personalWords.length,canSave?1:0);
    assert.deepEqual(state.personalWordTombstones,canSave?[]:['personal:friend']);
  }
});

test('reward ledger survives rolling learning evidence, daily cap and server restart',async()=>{
  const directory=await fs.mkdtemp(path.join(os.tmpdir(),'aisy-reward-ledger-'));
  const file=path.join(directory,'data.json');let db=createFileRepository(file);
  const DAY=86400000,start=Date.parse('2025-01-01T12:00:00Z');
  const facts=[],summary={summaryVersion:'vocabulary-session-summary-v1',objectiveAttempts:1};
  let word=migrateVocabularyProgress({word:'reliable'});
  const fact=(id,at)=>({id,at,module:'vocabulary',activity:'vocabulary_active_recall_session',metadata:summary});
  try{
    await db.createUser('alice','hash');
    for(let i=0;i<13;i++){
      const id=`session-${i}`,at=start+i*31*DAY;facts.push(fact(id,at));
      word=applyVocabularyOutcome(word,{mode:'english_production',outcome:'correct',sessionId:id,now:at});
      await db.upsertWordProgress('alice',[word]);
    }
    assert.equal(word.dimensions.spelling.checks.length,12);
    assert.equal((await db.getLearningRewardChecks('alice')).length,13);
    await db.close();db=createFileRepository(file);
    const next=start+13*31*DAY;for(let i=0;i<3;i++)facts.push(fact(`cap-${i}`,next+i));
    const before=calculateLearningRewards(facts,[word],await db.getLearningRewardChecks('alice'));
    facts.push(fact('fourth',next+100));word=applyVocabularyOutcome(word,{mode:'english_production',outcome:'correct',sessionId:'fourth',now:next+100});
    await db.upsertWordProgress('alice',[word]);await db.upsertWordProgress('alice',[word]);
    const after=calculateLearningRewards(facts,[word],await db.getLearningRewardChecks('alice'));
    assert.equal(after.points,before.points+2);assert.equal(after.delayedRecalls,13);
    assert.deepEqual(await db.getLearningRewardChecks('bob'),[]);
    await db.createUser('bob','hash');
    const authority={owner:'bob',ownerGeneration:0},offlineFacts=[];
    let offline=migrateVocabularyProgress({word:'resilient'}),outbox=null;
    for(let index=0;index<13;index++){
      const prior=offline,id=`offline-${index}`,at=start+index*31*DAY;
      offlineFacts.push(fact(id,at));
      offline=applyVocabularyOutcome(offline,{mode:'english_production',outcome:'correct',sessionId:id,now:at});
      outbox=enqueueWordProgress(outbox,authority,'resilient',offline,prior);
    }
    assert.equal(offline.dimensions.spelling.checks.length,12);
    assert.equal(readWordRewardChecks(outbox,authority).length,13);
    await db.upsertWordProgress('bob',readWordProgressOutbox(outbox,authority).map(entry=>entry.record),
      readWordRewardChecks(outbox,authority));
    const offlineRewards=calculateLearningRewards(offlineFacts,await db.getWordProgress('bob'),await db.getLearningRewardChecks('bob'));
    assert.equal(offlineRewards.points,154);assert.equal(offlineRewards.delayedRecalls,12);
    await db.deleteUserData('alice');assert.deepEqual(await db.getLearningRewardChecks('alice'),[]);
    await db.deleteUserData('bob');assert.deepEqual(await db.getLearningRewardChecks('bob'),[]);
  }finally{await db.close();const resolved=path.resolve(directory);
    if(!resolved.startsWith(path.resolve(os.tmpdir())+path.sep)||!path.basename(resolved).startsWith('aisy-reward-ledger-'))throw new Error('Unsafe cleanup');
    await fs.rm(resolved,{recursive:true,force:true});}
});

test('empty oral submissions and unregistered activities cannot mint rewards',()=>{
  const responses=[1,4,5,1].map(count=>({entries:Array.from({length:count},()=>({status:'skipped',recordingDurationSeconds:0}))}));
  assert.equal(hasCompletedOralRecording(responses),false);
  const rows=[{id:'oral',module:'speaking',activity:'full',status:'submitted',at:1000,hasRecording:false},
    ...[1,2,3].map(i=>({id:`fake${i}`,module:'grammar',activity:`grammar_fake_exam_${i}`,at:1000,maxScore:1,durationMs:1}))];
  assert.equal(calculateLearningRewards(rows,[]).points,0);
});

test('exam slices produce one distinct completion even after practice on the same day',()=>{
  for(const [module,activities] of [['reading',['reading_headings','reading_detail']],['listening',['listening_matching','listening_detail']]]){
    const rows=activities.map((activity,index)=>({id:`p-${index}`,module,activity,at:1000,maxScore:7,durationMs:10000}));
    const practice=calculateLearningRewards(rows,[]).points;
    const exam=activities.map((activity,index)=>({id:`e-${index}`,module,activity,at:2000,maxScore:7,durationMs:10000,
      metadata:{rewardKind:'full_section',rewardSessionId:'exam-123456'}}));
    assert.equal(calculateLearningRewards([...rows,exam[0]],[]).points,practice);
    assert.equal(calculateLearningRewards([...rows,...exam,...exam],[]).points,practice+20);
  }
});
