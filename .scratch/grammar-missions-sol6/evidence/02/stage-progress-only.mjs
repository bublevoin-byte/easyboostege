// Stage only this ticket's PROGRESS entry from HEAD in an isolated Git index.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

if (!process.env.GIT_INDEX_FILE) throw Error('Isolated GIT_INDEX_FILE is required');
const progressPath = 'PROGRESS.md';
const current = execFileSync('git', ['show', `HEAD:${progressPath}`]);
const marker = '## GRAMMAR MISSIONS — TICKET 02 RESPONSE FORMAT — 2026-09-28';
if (current.includes(Buffer.from(marker))) throw Error('Ticket 02 is already in HEAD');
const newline = current.includes(Buffer.from('\r\n')) ? '\r\n' : '\n';
const add = [
  marker,
  '',
  'Status: done. Three ambiguous two-gap questions now request complete sentences in grammar-core-v4.',
  'Archived grammar-core-v3 sessions and exams remain addressable; tests and learner-path evidence are in .scratch/grammar-missions-sol6/handoffs/02-response-format.md.',
  'Next available tickets are listed in .scratch/grammar-missions-sol6/map.md.',
  '',
].join(newline);
const buffer = Buffer.concat([
  current,
  Buffer.from(`${current.toString().endsWith(newline) ? '' : newline}${newline}${add}`, 'utf8'),
]);
const temporary = path.join(os.tmpdir(), `aisy-ticket02-progress-${process.pid}.md`);
try {
  await fs.writeFile(temporary, buffer);
  const blob = execFileSync('git', ['hash-object', '-w', temporary], { encoding: 'utf8' }).trim();
  const mode = execFileSync('git', ['ls-files', '-s', '--', progressPath], { encoding: 'utf8' }).split(' ')[0];
  execFileSync('git', ['update-index', '--add', '--cacheinfo', `${mode},${blob},${progressPath}`]);
  const working = await fs.readFile(progressPath);
  if (!working.includes(Buffer.from(marker))) {
    const workingNewline = working.includes(Buffer.from('\r\n')) ? '\r\n' : '\n';
    await fs.appendFile(progressPath,
      `${working.toString().endsWith(workingNewline) ? '' : workingNewline}${workingNewline}${add.replaceAll(newline, workingNewline)}`);
  }
  console.log(JSON.stringify({ path: progressPath, stagedBlob: blob, bytes: buffer.length }));
} finally {
  await fs.rm(temporary, { force: true });
}
