import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import express from 'express';
import {createFileRepository} from '../storage/file-repository.js';
import {createProgressRoutes} from '../routes/progress.js';
import {createAdaptiveLearningRoutes} from '../routes/adaptive-learning.js';
import {ADAPTIVE_ACTIVITY_REGISTRY} from '../adaptive-learning/session.js';
import {completeShortAdaptiveDiagnostic} from './support/adaptive-diagnostic-public.js';
import {applyVocabularyOutcome,buildVocabularyModuleAttempt,migrateVocabularyProgress} from '../public/vocabulary-domain.js';
import {moduleAttemptSchema} from '../validation/module-attempt.js';
import {adaptiveVocabularyMetadata} from '../adaptive-learning/evidence-quality.js';

const directory=await fs.mkdtemp(path.join(os.tmpdir(),'aisy-review-adaptive-reward-'));
const db=createFileRepository(path.join(directory,'data.json'));
const owner=await db.createTelegramUser(96351,'Reward proof');
await db.grantDays(96351,30,owner);
const authentication={auth(req,res,next){req.user=owner;next()}};
const app=express();app.use(express.json());
app.use(createProgressRoutes({authentication,db}));
app.use(createAdaptiveLearningRoutes({authentication,db,enabled:true,
 executionTokenSecret:'adaptive-review-token-secret-32-characters',activityRegistry:{...ADAPTIVE_ACTIVITY_REGISTRY,
 activities:ADAPTIVE_ACTIVITY_REGISTRY.activities.filter(item=>item.module==='vocabulary')}}));
app.use((error,req,res,next)=>res.status(500).json({error:{code:error.code||error.message}}));
const server=app.listen(0,'127.0.0.1');await new Promise(resolve=>server.once('listening',resolve));
const request=(username,url,options={})=>fetch(`http://127.0.0.1:${server.address().port}${url}`,{...options,
headers:{'Content-Type':'application/json','X-EasyBoost-Expected-Owner':username,...options.headers}});
async function json(url,method,body,key){const response=await request(owner,url,{method,body:JSON.stringify(body),headers:key?{'Idempotency-Key':key}:{}});
 const data=await response.json();assert.ok(response.ok,JSON.stringify({url,status:response.status,data}));return data}
try{
 await completeShortAdaptiveDiagnostic(request,owner,'review-adaptive-reward');
 await json('/api/v1/adaptive-learning/goal','PUT',{targetExam:'ege_english',targetScore:85,examDate:'2027-06-01',weeklyMinutes:300},'review-reward-goal-0001');
 const {preview}=await json('/api/v1/adaptive-learning/sessions/preview','POST',{durationMinutes:15});
 const {session}=await json('/api/v1/adaptive-learning/sessions','POST',{durationMinutes:15,previewFingerprint:preview.previewFingerprint},'review-reward-create-0001');
 const block=session.blocks[0];assert.equal(block.module,'vocabulary');
 const started=await json(`/api/v1/adaptive-learning/sessions/${session.id}/start`,'POST',{blockId:block.id,expectedRevision:0},'review-reward-start-0001');
 const originalSessionId=crypto.randomUUID(),binding={username:owner,generation:0};let passed;
 const wordsSource=await fs.readFile(new URL('../public/screens/words-runtime.js',import.meta.url),'utf8');
 const producer=wordsSource.slice(wordsSource.indexOf('function wReportSessionAttempt(){'),wordsSource.indexOf('function wRenderSummary('));
 const context={W_MODULE_ATTEMPT_REPORTED:false,W_SESSION_ATTEMPT_ID:originalSessionId,
 W_ADAPTIVE_ACTIVITY:block.activityId,W_ADAPTIVE_REPORTED:false,W_REPORT_PENDING:null,SRV:true,TOKEN:'test',
 S:{vocabularyRunner:{sessionId:originalSessionId,startedAt:Date.now()-65000,phase:'summary',summarySaved:true,
   owner:binding,adaptiveActivity:block.activityId,moduleAttemptReported:false,
   events:[{word:'reliable',mode:'english_production',outcome:'correct',independentSuccess:true}]}},
 buildVocabularyModuleAttempt,wSameOwner:()=>true,currentOwnerBinding:()=>binding,save:()=>true,wRefreshRewards:async()=>{},wArea:()=>null,
 completeAdaptiveModuleActivity:payload=>{passed=payload;return true}};
 assert.equal(await vm.runInNewContext(producer+';wReportSessionAttempt()',context),true);
 assert.equal(passed.attemptId,originalSessionId);
 assert.equal(passed.metadata?.summaryVersion,'vocabulary-session-summary-v1');
 const source=await fs.readFile(new URL('../public/adaptive-session-runtime.js',import.meta.url),'utf8');
 const identityFunction=source.slice(source.indexOf('function uuidValue('),source.indexOf('function blockIdValue('));
 const metadataFunctions=source.slice(source.indexOf('function assistedMetadata('),source.indexOf('function validPending('));
 const runtimeFunction=source.slice(source.indexOf('async function sendModuleCompletion('),source.indexOf('async function completeAdaptiveServerAttemptUnlocked('));
 const state={active:{module:'vocabulary',activityId:block.activityId,executionClaim:started.executionClaim,startedAt:Date.now()-65000}};
 const rt=vm.createContext({read:()=>state,requireWrite:value=>value,navigator:{onLine:false},uuid:()=>crypto.randomUUID()});
 vm.runInContext(identityFunction+metadataFunctions+runtimeFunction+';this.complete=completeAdaptiveModuleActivityUnlocked',rt);
 assert.equal((await rt.complete(passed)).queued,true);
 const payload=JSON.parse(JSON.stringify(state.active.pending.payload));
 assert.equal(payload.id,originalSessionId);
 assert.equal(payload.metadata?.summaryVersion,'vocabulary-session-summary-v1');
 const recorded=await json('/api/v1/module-attempts','POST',{owner,...payload});
 const advanced=await json(`/api/v1/adaptive-learning/sessions/${session.id}/advance`,'POST',{blockId:block.id,expectedRevision:1,attempt:{type:'module',id:payload.id}},'review-reward-advance-0001');
 const rewards=await (await request(owner,'/api/v1/learning-rewards')).json();
 assert.equal(recorded.id,originalSessionId);
 assert.equal(advanced.completedBlock.activityId,block.activityId);
 assert.equal(rewards.points,10);
 assert.equal(rewards.completedSessions,1);
 assert.equal(rewards.achievements.find(badge=>badge.id==='first-step').earned,true);
 const baselineId=crypto.randomUUID(),old=Date.now()-40*86400000;
 const baselineAttempt=buildVocabularyModuleAttempt([{word:'reliable',mode:'english_production',
   outcome:'correct',independentSuccess:true}],{id:baselineId,durationMs:60_000});
 await json('/api/v1/module-attempts','POST',{owner,...baselineAttempt});
 let word=applyVocabularyOutcome(migrateVocabularyProgress({word:'reliable'}),
   {mode:'english_production',outcome:'correct',sessionId:baselineId,now:old});
 word=applyVocabularyOutcome(word,{mode:'english_production',outcome:'correct',
   sessionId:originalSessionId,now:Date.now()});
 await db.upsertWordProgress(owner,[word]);
 const withRecall=await(await request(owner,'/api/v1/learning-rewards')).json();
 assert.equal(withRecall.delayedRecalls,1);
 assert.equal(withRecall.points,22);
 const assisted=buildVocabularyModuleAttempt([{word:'reliable',mode:'english_production',
   outcome:'correct',independentSuccess:false,assisted:true}],
   {id:crypto.randomUUID(),activity:block.activityId});
 assert.equal(moduleAttemptSchema.safeParse(assisted).success,true);
 assert.equal(adaptiveVocabularyMetadata(assisted,block).assistedCorrect,1);
 assert.equal(assisted.score,0);
 assert.equal(moduleAttemptSchema.safeParse({...assisted,metadata:{...assisted.metadata,objectiveCorrect:9}}).success,false);
}finally{
 await new Promise(resolve=>server.close(resolve));await db.close();
 const resolved=path.resolve(directory);if(!resolved.startsWith(path.resolve(os.tmpdir())+path.sep)||!path.basename(resolved).startsWith('aisy-review-adaptive-reward-'))throw new Error('Unsafe cleanup');
 await fs.rm(resolved,{recursive:true,force:true});
}
