import fs from 'node:fs';
import vm from 'node:vm';
import { GRAMMAR_CATALOG as catalog } from '../../../../public/grammar-catalog.js';

// Execute the current production gExplain function; stub only DOM/integration boundaries.
// This is a renderer unit probe, not a browser/device test.
const source=fs.readFileSync(new URL('../../../../public/screens/grammar.js',import.meta.url),'utf8');
const start=source.indexOf('function gExplain('),end=source.indexOf('function gAfterExplain(',start);
if(start<0||end<0) throw new Error('Current gExplain source not found');
const productionFunction=source.slice(start,end);
const results=[];
for(const [topic,index] of [[1,0],[1,7],[2,7],[3,7]]) {
  const q=catalog.bank[topic].f[index],it={k:'input',q,t:topic,source:'builtin'};
  const area={innerHTML:''};
  const context={GS:{queue:[it],i:0,t:topic,draftAnswer:q.ans[0],answerAssisted:false,itemOutcomes:[{id:q.id,correct:true}]},G_TOPICS:catalog.topics,
    ui:{escapeHtml:value=>String(value).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')},
    gIsPracticeSession:()=>false,gArea:()=>area,gSetHeader:()=>{},gIllustration:()=>'',gSetPrimaryAction:()=>{},gFocus:()=>{},gAnim:()=>{},it,
  };
  vm.runInNewContext(`${productionFunction}\ngExplain(it,it.q.ans[0],false,true);`,context);
  const renderedExample=/<p class="grammar-feedback__example">([\s\S]*?)<\/p>/u.exec(area.innerHTML)?.[1];
  results.push({id:q.id,prompt:q.s,answer:q.ans[0],renderedExample,unfilledBlank:renderedExample.includes('_____'),passed:!renderedExample.includes('_____')});
}
const result={verdict:results.every(r=>r.passed)?'PASS':'FAIL',results};
fs.writeFileSync(new URL('render-probe-results.json',import.meta.url),JSON.stringify(result,null,2));
console.log(JSON.stringify(result,null,2));
if(result.verdict==='FAIL')process.exitCode=1;
