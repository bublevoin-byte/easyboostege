import fs from 'node:fs';
import { GRAMMAR_CATALOG as catalog } from '../../../../public/grammar-catalog.js';
import { EasyBoostGrammar as grammar } from '../../../../public/modules/grammar.js';
const items=Object.values(catalog.bank).flatMap(bank=>Object.values(bank).flat());
const cases=[
 ['core.g.1.correction.5',"We're not waiting for anyone.",'Equivalent standard contraction; keeps required are and negation.'],
 ['core.g.4.transform.4',"We're meeting the guide at ten tomorrow.",'Equivalent standard contraction of the full canonical answer.'],
 ['core.g.4.correction.6',"I promise I'll call you tonight.",'Equivalent standard contraction of will.'],
 ['core.g.13.correction.8','We had not eaten before the trip.','Full form of canonical had not contraction.'],
 ['core.g.6.correction.8',"If she had called, I wouldn't have answered her.",'Equivalent standard contraction of would not.'],
 ['core.g.3.transform.3','Yesterday I sent the parcel.','Optional comma after short introductory yesterday.'],
 ['core.g.1.transform.4','Usually Kate goes to the gym.','Optional comma after introductory frequency adverb.'],
 ['core.g.8.correction.1',"You needn't pay; admission is free.",'Same meaning of lack of necessity; task does not require have to.'],
 ['core.g.1.f.8','are waiting','Both blank forms; instruction says write the word form.'],
 ['core.g.1.f.8','Are your cousins waiting outside right now?','Complete grammatical sentence; task never explains required internal fragment.'],
 ['core.g.2.f.8','did call','Both blank forms; instruction says write the word form.'],
 ['core.g.3.f.8','have tried','Both blank forms; instruction says write the word form.'],
];
const result=cases.map(([id,answer,rationale])=>{const item=items.find(q=>q.id===id);return {id,prompt:item.s,accepted:item.ans,answer,rationale,actual:grammar.checkPracticeAnswer(item,answer),expectedCorrect:true};});
const diagnosticQuestion=items.find(q=>q.id==='core.g.1.f.1');
const diagnosticExamples=['watchse','watch','is watching','banana'].map(answer=>({answer,...grammar.checkPracticeAnswer(diagnosticQuestion,answer)}));
const predictableTopics=[2,5,16,17].map(topic=>({topic,trials:Array.from({length:100},(_,seed)=>{const queue=grammar.buildActiveTopicQueue(catalog.bank[topic],topic,`audit-${seed}`);const choices=queue.filter(item=>item.k==='choice');return choices.every(item=>grammar.checkPracticeAnswer(item,1).correct);}).filter(Boolean).length,totalTrials:100}));
const englishByTopic=Object.entries(catalog.bank).map(([topic,bank])=>{const qs=[...bank.c,...bank.f,...bank.correction,...bank.transform];return {topic:Number(topic),englishOnlyExplanation:qs.filter(q=>!/[а-яё]/iu.test(q.e)).length,total:qs.length};});
const contracts={multiBlankInputs:items.filter(q=>q.type==='input'&&(q.s.match(/_____/g)||[]).length>1).map(q=>({id:q.id,prompt:q.s,canonical:q.ans[0]})),choiceLeakageFuture:catalog.bank[4].c.map(q=>({id:q.id,prompt:q.t.join(' _____ '),correct:q.o[q.a]}))};
const data={verdict:result.every(r=>r.actual.correct===r.expectedCorrect)?'PASS':'FAIL',failedCorrectAnswerCases:result.filter(r=>!r.actual.correct).length,totalCases:result.length,cases:result,diagnosticExamples,predictableTopics,englishByTopic,contracts};
fs.writeFileSync(new URL('content-probe-results.json',import.meta.url),JSON.stringify(data,null,2));
console.log(JSON.stringify(data,null,2));
if(data.verdict==='FAIL')process.exitCode=1;
