import fs from 'node:fs';
import { GRAMMAR_CATALOG as catalog, grammarCatalogCoverage } from '../../../../public/grammar-catalog.js';
import { EasyBoostGrammar as grammar } from '../../../../public/modules/grammar.js';

const out = new URL('./', import.meta.url);
const activeKinds = ['c','f','correction','transform'];
const count = values => values.reduce((result, value) => { result[value]=(result[value]||0)+1;return result; },{});
const rows = Object.entries(catalog.bank).flatMap(([topic, bank])=>Object.entries(bank).flatMap(([kind,items])=>items.map(item=>({topic:Number(topic),name:catalog.topics[topic].n,kind,...item}))));
const active = rows.filter(item=>activeKinds.includes(item.kind));
const choices = active.filter(item=>item.type==='choice');
const textRows = active.filter(item=>item.type!=='choice');
const pairs = Object.groupBy(active, item=>item.transferPair);
const report={catalog:grammarCatalogCoverage(catalog),activeCount:active.length,difficulties:count(active.map(item=>item.difficulty)),correctChoicePositions:count(choices.map(item=>item.a+1)),byTopic:Object.entries(catalog.bank).map(([topic,bank])=>({topic:Number(topic),name:catalog.topics[topic].n,counts:Object.fromEntries(Object.entries(bank).map(([kind,items])=>[kind,items.length])),positions:count(bank.c.map(item=>item.a+1)),difficulties:count(active.filter(item=>item.topic===Number(topic)).map(item=>item.difficulty))})),answersWithAlternatives:textRows.filter(item=>item.ans.length>1).length,textItems:textRows.length,englishOnlyExplanations:active.filter(item=>!/[а-яё]/iu.test(item.e)).length,pairs:Object.keys(pairs).length,sameAnswerPairs:Object.values(pairs).filter(items=>{const answer=item=>item.type==='choice'?[item.o[item.a]]:item.ans;return answer(items[0]).some(x=>answer(items[1]).includes(x));}).map(items=>items.map(item=>item.id)),canonicalFailures:active.filter(item=>!grammar.checkPracticeAnswer(item,item.type==='choice'?item.a:item.ans[0]).correct).map(item=>item.id)};
fs.writeFileSync(new URL('inventory.json',out),JSON.stringify(report,null,2));
fs.writeFileSync(new URL('bank.json',out),JSON.stringify(catalog,null,2));
const sample=[];
for (const [topic,bank] of Object.entries(catalog.bank)) for(const kind of activeKinds) {
  const byDifficulty=Object.groupBy(bank[kind], item=>item.difficulty);
  for(const items of Object.values(byDifficulty)) {
    for(const item of [items[0],items.at(-1)]) if(!sample.some(x=>x.id===item.id)) sample.push({topic:Number(topic),name:catalog.topics[topic].n,kind,...item});
  }
}
fs.writeFileSync(new URL('sample.json',out),JSON.stringify(sample,null,2));
const compact=values=>values.map(item=>`${item.id} [d${item.difficulty}] ${item.t?item.t.join(' _____ '):item.s} | ${item.o?item.o.map((x,i)=>`${i===item.a?'*':''}${x}`).join(' / '):item.ans.join(' / ')} | ${item.e}`).join('\n');
fs.writeFileSync(new URL('sample.txt',out),compact(sample));
fs.writeFileSync(new URL('all-active.txt',out),compact(active));
console.log(JSON.stringify({...report,catalog:{...report.catalog,itemIds:undefined},sameAnswerPairs:report.sameAnswerPairs.length,sampleCount:sample.length},null,2));
