// One-time audit helper: stage the ticket-01 progress entry from HEAD in an
// isolated GIT_INDEX_FILE without capturing unrelated working-tree edits.
import {execFileSync} from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

if (!process.env.GIT_INDEX_FILE) throw Error('Isolated GIT_INDEX_FILE is required');
const progressPath='PROGRESS.md';
const current=execFileSync('git',['show',`HEAD:${progressPath}`]);
const marker='## GRAMMAR MISSIONS — TICKET 01 BASELINE — 2026-09-28';
if(current.includes(Buffer.from(marker))) throw Error('Ticket 01 is already in HEAD');
const newline=current.includes(Buffer.from('\r\n'))?'\r\n':'\n';
const add=[
  marker,
  '',
  'Status: done. Current-code baseline and reproduction evidence: .scratch/grammar-missions-sol6/baseline.md.',
  'Ticket: .scratch/grammar-missions-sol6/issues/01-baseline.md. Product code unchanged.',
  'Next available ticket is selected from .scratch/grammar-missions-sol6/map.md after dependency checks.',
  '',
].join(newline);
const buffer=Buffer.concat([current,Buffer.from(`${current.toString().endsWith(newline)?'':newline}${newline}${add}`, 'utf8')]);
const temporary=path.join(os.tmpdir(),`aisy-ticket01-progress-${process.pid}.md`);
try{
  await fs.writeFile(temporary,buffer);
  const blob=execFileSync('git',['hash-object','-w',temporary],{encoding:'utf8'}).trim();
  const mode=execFileSync('git',['ls-files','-s','--',progressPath],{encoding:'utf8'}).split(' ')[0];
  execFileSync('git',['update-index','--add','--cacheinfo',`${mode},${blob},${progressPath}`]);
  const working=await fs.readFile(progressPath);
  if(!working.includes(Buffer.from(marker))){
    const workingNewline=working.includes(Buffer.from('\r\n'))?'\r\n':'\n';
    await fs.appendFile(progressPath,`${working.toString().endsWith(workingNewline)?'':workingNewline}${workingNewline}${add.replaceAll(newline,workingNewline)}`);
  }
  console.log(JSON.stringify({path:progressPath,stagedBlob:blob,bytes:buffer.length}));
}finally{await fs.rm(temporary,{force:true});}
