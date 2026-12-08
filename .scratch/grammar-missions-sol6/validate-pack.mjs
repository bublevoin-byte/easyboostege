// Documentation integrity check. Does not run implementation or change statuses.
import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
const base=fileURLToPath(new URL('.',import.meta.url)),dir=path.join(base,'issues');
const files=(await fs.readdir(dir)).filter(n=>/^\d\d-.*\.md$/.test(n)).sort();
const problems=[],tasks=[];
const permitted=new Set(['ready-for-agent','ready-for-human','in-progress','done','failed','needs-info','needs-triage','wontfix']);
for(const name of files){
 const text=await fs.readFile(path.join(dir,name),'utf8');
 const id=name.slice(0,2),title=text.match(/^# (\d\d) — (.+)$/m);
 const status=text.match(/^Status: (.+)$/m)?.[1],block=text.match(/^Blocked by: (.+)$/m)?.[1];
 if(!title||title[1]!==id)problems.push(`${name}: heading/filename mismatch`);
 if(!permitted.has(status))problems.push(`${name}: unknown status ${status}`);
 if(!block)problems.push(`${name}: no dependency field`);
 const deps=!block||block==='—'?[]:block.split(',').map(n=>n.trim());
 for(const h of ['## Наблюдаемый результат','## Прочитать до работы','## Что сделать','## Границы и файлы','## Definition of Done','## Проверка','## Comments'])if(!text.includes(h))problems.push(`${name}: missing ${h}`);
 tasks.push({id,name,title:title?.[2],status,deps});
}
const ids=new Set(tasks.map(t=>t.id));
for(let n=1;n<=42;n++)if(!ids.has(String(n).padStart(2,'0')))problems.push(`Missing task ${n}`);
if(tasks.length!==42)problems.push(`Expected42tasks, found${tasks.length}`);
for(const t of tasks)for(const d of t.deps){if(!ids.has(d))problems.push(`${t.id}: missing dependency ${d}`);if(Number(d)>=Number(t.id))problems.push(`${t.id}: forward/self dependency ${d}`);}
const visited=new Set(),active=new Set(),byId=new Map(tasks.map(t=>[t.id,t]));
function visit(id){if(active.has(id)){problems.push(`Cycle at ${id}`);return;}if(visited.has(id))return;active.add(id);for(const d of byId.get(id)?.deps||[])visit(d);active.delete(id);visited.add(id);}
tasks.forEach(t=>visit(t.id));
const required=['README.md','START-HERE-SOL6.md','spec.md','contracts.md','content.md','ux.md','acceptance.md','map.md','decision-log.md','handoff-template.md'];
for(const n of required){try{await fs.access(path.join(base,n));}catch{problems.push(`Missing ${n}`);}}
let links=0;
for(const filename of [...required.map(n=>path.join(base,n)),...files.map(n=>path.join(dir,n))]){
 const text=await fs.readFile(filename,'utf8');
 for(const m of text.matchAll(/\[[^\]\n]+\]\(([^)]+)\)/g)){
  const value=m[1].replace(/^<|>$/g,'').split('#')[0];if(!value||/^(https?:|codex:|app:)/.test(value))continue;
  const target=path.resolve(path.dirname(filename),decodeURIComponent(value));try{await fs.access(target);links++;}catch{problems.push(`${path.basename(filename)}: broken link ${value}`);}
 }
 for(const m of text.matchAll(/issues\/(\d\d-[a-z0-9-]+\.md)/g)){try{await fs.access(path.join(dir,m[1]));}catch{problems.push(`${path.basename(filename)}: missing issue reference ${m[1]}`);}}
}
const completed=new Set(tasks.filter(t=>t.status==='done').map(t=>t.id));
const summary={tickets:tasks.length,human:tasks.filter(t=>t.status==='ready-for-human').map(t=>t.id),inProgress:tasks.filter(t=>t.status==='in-progress').map(t=>t.id),availableNow:tasks.filter(t=>t.status==='ready-for-agent'&&t.deps.every(d=>completed.has(d))).map(t=>t.id),linksChecked:links,problems};
await fs.writeFile(path.join(base,'package-check.json'),JSON.stringify(summary,null,2));
console.log(JSON.stringify(summary,null,2));if(problems.length)process.exitCode=1;
