// Audit-only: real screen/module seams, isolated DOM/storage/network collaborators.
// Run from server repository: node ../../.scratch/grammar-audit-20260927/reliability/probe.mjs
import fs from 'node:fs/promises';
import vm from 'node:vm';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';
const root = process.cwd();
const imp = p => import(pathToFileURL(path.join(root,p)));
const catalog = await imp('public/grammar-catalog.js');
const domain = await imp('public/grammar-domain-contract.js');
const {EasyBoostGrammar: grammar} = await imp('public/modules/grammar.js');
const {grammarMasteryEventSchema} = await imp('validation/grammar-mastery.js');
const {calculateLearningRewards} = await imp('services/vocabulary-rewards.js');
const {buildGrammarRecommendation} = await imp('services/grammar-recommendation.js');
const source = (await fs.readFile(path.join(root,'public/screens/grammar.js'),'utf8'))
  .replace(/^import(?:[\s\S]*?)from '[^']+';\r?\n/gmu,'')
  .replace(/^import '[^']+';\r?\n/gmu,'')
  .replace(/^export \{[\s\S]*?\};\s*$/mu,'');
const NOW = 1_800_000_000_000;
let counter = 0;
class FixedDate extends Date { static now(){return NOW;} }
const clone = v => JSON.parse(JSON.stringify(v));
function screen(state={grammarMastery:{}}){
  const nodes = new Map(); let durable = clone(state), crashPhase=null;
  const el = id => {if(!nodes.has(id))nodes.set(id,{innerHTML:'',textContent:'',value:'',style:{},classList:{add(){},remove(){}},setAttribute(){},focus(){},replaceChildren(){},querySelector(){return null;},parentElement:{setAttribute(){}}});return nodes.get(id);};
  const sandbox = { ...catalog,...domain, grammarModule:grammar, S:state, SRV:false,TOKEN:null,
    Date:FixedDate,Math,Object,Map,Set,Array,Number,String,Boolean,JSON,Promise,
    crypto:{randomUUID:()=>`00000000-0000-4000-8000-${String(++counter).padStart(12,'0')}`},
    currentOwnerBinding:()=>({username:'audit-only',generation:1}),
    document:{getElementById:el,querySelector:()=>null,querySelectorAll:()=>[el('choice0'),el('choice1'),el('choice2'),el('choice3')]},
    window:{addEventListener(){},EasyBoostSync:{canQueueGrammarMasteryEvent:()=>true,saveGrammarMasteryEvent:async()=>false}},navigator:{onLine:false},
    requestAnimationFrame:f=>f(),clearInterval(){},setInterval(){},
    illustrationMarkup:()=>'',englishTextHelpMarkup:(s,e,o)=>o?.displayHtml||e(s),attachEnglishTextHelp(){},
    ui:{escapeHtml:s=>String(s??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;')},
    setTxt:(id,t)=>{el(id).textContent=t;},gSync(){},
    save(){durable=clone(state);if(state.grammarRunner?.phase===crashPhase)throw Error('AUDIT_SIMULATED_RELOAD');},
    registerRouteHook(){},registerAuthorityReset(){},registerScreenGenerator(){},
    apiGet:async()=>{throw Error('No network in audit');},apiPost:async()=>{throw Error('No network in audit');},
    generateAiContent:async()=>{throw Error('No paid AI in audit');},apiIsAuthorityFailure:()=>false,
    apiResponseOwner:()=>null,invalidateLearningAuthority:async()=>{},trWord(){},
    registerVoiceTutorError:async()=>null,voiceTutorButton:()=>'',recordCompletedLearningActivity:async()=>({saved:true}),
    examModule:{grammarDashboard:()=>({stageCounts:{confirmed:0,stable:0},dueTopicIds:[],weakErrorTypes:[]})},gExamFmt:()=>'',
  };
  vm.createContext(sandbox);vm.runInContext(source,sandbox);
  return {sandbox,run:s=>vm.runInContext(s,sandbox),el,durable:()=>durable,crashOn:p=>{crashPhase=p;}};
}
const results=[];
async function check(name,fn){try{results.push({name,status:'PASS',observed:await fn()});}catch(e){results.push({name,status:'FAIL',message:e.message,observed:e.observed});}}
function symptom(expected,actual,observed){try{assert.equal(actual,expected);}catch(e){e.observed=observed;throw e;}}

await check('Double-submit commits one choice outcome',()=>{
  const h=screen();h.run('gStart(1);GS.selectedChoice=GS.queue[0].q.a;gSubmitChoice(GS.uiToken);gSubmitChoice(GS.uiToken)');
  const value=h.run('({done:GS.done,ok:GS.ok,outcomes:GS.itemOutcomes.length})');assert.deepEqual(clone(value),{done:1,ok:1,outcomes:1});return value;
});
await check('Ordinary reload preserves selected answer and explanation',()=>{
  const h=screen();h.run('gStart(1);GS.selectedChoice=GS.queue[0].q.a;gSubmitChoice(GS.uiToken)');
  const h2=screen(h.durable());h2.run('initGrammar()');const observed=h2.run('({index:GS.i,done:GS.done,phase:GS.phase,selected:GS.selectedChoice})');
  assert.equal(observed.done,1);assert.equal(observed.phase,'explain');return observed;
});
await check('Reload from durable next-step checkpoint must not skip unanswered item',()=>{
  const h=screen();h.run('gStart(1);GS.selectedChoice=GS.queue[0].q.a;gSubmitChoice(GS.uiToken)');h.crashOn('advance');
  try{h.run('gAfterExplain()');}catch(e){assert.equal(e.message,'AUDIT_SIMULATED_RELOAD');}
  const checkpoint=h.durable().grammarRunner;const h2=screen(h.durable());h2.run('initGrammar()');
  const observed={checkpoint:{i:checkpoint.i,done:checkpoint.done,phase:checkpoint.phase},restored:h2.run('({i:GS.i,done:GS.done,phase:GS.phase,shownItem:GS.queue[GS.i].q.id,expectedItem:GS.queue[1].q.id})')};
  symptom(1,observed.restored.i,observed);return observed;
});
await check('Spaced review should bound repeated failure on the same two questions',()=>{
  const learned=grammar.migrateMasteryRecord({masteryVersion:2,stage:'learned',eligibleAt:1});
  const h=screen({grammarMastery:{1:learned}});h.run('gReview()');
  const start=h.run('GS.queue.length');
  for(let i=0;i<12;i++){h.run("document.getElementById('g_inp').value='wrong';gSubmit(GS.uiToken);gAfterExplain()");}
  const observed=h.run('({initial:2,done:GS.done,queueLength:GS.queue.length,remaining:GS.queue.length-GS.i,uniqueItems:new Set(GS.queue.map(x=>x.q.id)).size})');
  assert.equal(start,2);symptom(true,observed.queueLength<=6,observed);return observed;
});
await check('Assisted perfect first practice should be marked started',()=>{
  const h=screen();h.run('gStart(1);gTheory(1);gResume()');
  for(let i=0;i<16;i++){
    h.run("var item=GS.queue[GS.i];if(item.k==='choice'){GS.selectedChoice=item.q.a;gSubmitChoice(GS.uiToken)}else{document.getElementById('g_inp').value=item.q.ans[0];gSubmit(GS.uiToken)}");
    if(i<15)h.run('gAfterExplain()');
  }
  const event=clone(h.run('gCompletionEvent(GS)'));
  const parsed=grammarMasteryEventSchema.safeParse({topicId:1,event});assert.equal(parsed.success,true);
  const record=grammar.reduceMastery(null,event,{clockAuthority:'server',now:NOW,topicId:1});
  const observed={assisted:event.assisted,items:event.session.items.length,stage:record.stage,label:grammar.masteryView(record).label,stats:record.stats};
  symptom('learning',record.stage,observed);return observed;
});
await check('Same activity cannot farm repeat points on one day; points denote participation',()=>{
  const activity=grammar.activityId(1,'topic_practice');
  const rows=Array.from({length:10},(_,i)=>({id:`audit-${i}`,module:'grammar',activity,at:NOW+i*1000,durationMs:1000,score:0,maxScore:16,metadata:{helpUsed:true}}));
  const value=calculateLearningRewards(rows,[]);assert.equal(value.points,10);assert.equal(value.completedSessions,1);return value;
});

await check('Changing only saved transition phase identifies the double-advance cause',()=>{
  const h=screen();h.run('gStart(1);GS.selectedChoice=GS.queue[0].q.a;gSubmitChoice(GS.uiToken)');h.crashOn('advance');
  try{h.run('gAfterExplain()');}catch{}
  const changed=clone(h.durable());changed.grammarRunner.phase='question';
  const h2=screen(changed);h2.run('initGrammar()');const value=h2.run('({i:GS.i,done:GS.done,queueLength:GS.queue.length})');assert.equal(value.i,1);return value;
});
await check('Module-history queue refusal must remain retryable instead of marked reported',async()=>{
  const h=screen();let calls=0;
  h.sandbox.window.EasyBoostSync.currentOwnerBinding=h.sandbox.currentOwnerBinding;
  h.sandbox.window.EasyBoostSync.saveModuleAttempt=async()=>{calls++;return{status:'queue_full',code:'MODULE_ATTEMPT_QUEUE_FULL'};};
  h.sandbox.loadAdaptiveSessionRuntime=async()=>({adaptiveRuntimeSnapshot:()=>({active:null})});
  const recorder=(await fs.readFile(path.join(root,'public/learning-activity-recorder.js'),'utf8'))
    .replace(/^import(?:[\s\S]*?)from '[^']+';\r?\n/gmu,'').replace(/^export /gmu,'');
  vm.runInContext(recorder,h.sandbox);
  h.run("var auditEvidence=gEvidence(grammarModule.activityId(1,'topic_practice'));auditEvidence.score=16;auditEvidence.maxScore=16;gReportEvidence(auditEvidence,{mode:'topic_practice',source:'builtin',helpUsed:false})");
  await new Promise(resolve=>setImmediate(resolve));
  h.run("gReportEvidence(auditEvidence,{mode:'topic_practice',source:'builtin',helpUsed:false})");
  await new Promise(resolve=>setImmediate(resolve));
  const observed={returnedStatus:'MODULE_ATTEMPT_QUEUE_FULL',reported:h.run('auditEvidence.reported'),recordCalls:calls};symptom(false,observed.reported,observed);return observed;
});
await check('A corrected weakness should stop being the only recent recommendation',()=>{
  const h=screen();let saved=null,sessionNumber=0;
  function finishPractice(wrongFirst){
    h.run('gStart(1)');
    let count=0;
    while(h.run('GS.i<GS.queue.length')){
      if(wrongFirst&&count===0)h.run('GS.selectedChoice=(GS.queue[0].q.a+1)%4;gSubmitChoice(GS.uiToken)');
      else h.run("var item=GS.queue[GS.i];if(item.k==='choice'){GS.selectedChoice=item.q.a;gSubmitChoice(GS.uiToken)}else{document.getElementById('g_inp').value=item.q.ans[0];gSubmit(GS.uiToken)}");
      count++;
      if(h.run('GS.i===GS.queue.length-1'))break;
      h.run('gAfterExplain()');
    }
    const event=clone(h.run('gCompletionEvent(GS)'));
    assert.equal(grammarMasteryEventSchema.safeParse({topicId:1,event}).success,true);
    saved=grammar.reduceMastery(saved,event,{clockAuthority:'server',now:NOW+(++sessionNumber)*1000,topicId:1});
    h.sandbox.S.grammarMastery[1]=saved;h.run('GS=null;S.grammarRunner=null');return event;
  }
  const first=finishPractice(true);
  for(let i=0;i<3;i++)finishPractice(false);
  const recommendation=buildGrammarRecommendation({mastery:{1:saved},catalog:catalog.GRAMMAR_CATALOG,now:new Date(NOW+5000)});
  const observed={originalError:first.session.items.find(x=>!x.correct),subsequentPerfectSessions:3,correct:saved.stats.correct,stage:saved.stage,recommendation};
  symptom(false,recommendation.reasonCodes.includes('recent_weakness'),observed);return observed;
});

const out = new URL('./reliability-probe-results.json',import.meta.url);await fs.writeFile(out,JSON.stringify({timestamp:new Date().toISOString(),seam:'real screen evaluated with mocked DOM/storage/network; real grammar reducer/schema/rewards',results},null,2));
for(const r of results)console.log(`${r.status}: ${r.name}\n${JSON.stringify(r.observed??r.message)}`);
process.exitCode=results.some(r=>r.status==='FAIL')?1:0;
