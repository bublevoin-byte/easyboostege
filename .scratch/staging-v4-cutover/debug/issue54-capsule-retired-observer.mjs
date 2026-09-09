// LOCAL FIXTURE ONLY. Never imports recovery or mutates controller metadata.
// Stop/kill is limited to the actual typed fixture owner's exact pid/startTime.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';

assert.equal(process.platform, 'linux');
assert.equal(process.argv.length, 5);
const [ownerFlag, commandRoot, receiptPath] = process.argv.slice(2);
assert.ok(ownerFlag.startsWith('/tmp/easyboost-deploy-'));
const fixtureRoot = path.dirname(ownerFlag);
assert.ok(commandRoot.startsWith(`${fixtureRoot}/easyboost-posix-session-controls/.staging-command-controls.`));
assert.equal(path.dirname(receiptPath), fixtureRoot);
const slots = new Set(Array.from({ length: 1024 }, (_, index) =>
  `.easyboost-staging-quarantine-slot.${createHash('sha256')
    .update(`easyboost-staging-quarantine-slot-v1\0${index}`).digest('hex')}.tombstone`));
let owner;
function processState() {
  assert.ok(Number.isSafeInteger(owner.pid) && owner.pid > 1);
  const raw = fs.readFileSync(`/proc/${owner.pid}/stat`, 'utf8');
  const fields = raw.slice(raw.lastIndexOf(')') + 2).split(' ');
  assert.equal(fields[19], String(owner.startTime));
  return fields[0];
}
function privateRecord(file) {
  const before = fs.lstatSync(file, { bigint: true });
  assert.ok(before.isFile() && before.uid === 0n && before.gid === 0n && before.nlink === 1n
    && (before.mode & 0o777n) === 0o600n && before.size <= 8192n);
  const fd = fs.openSync(file, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW);
  try {
    const bytes = fs.readFileSync(fd);
    const after = fs.fstatSync(fd, { bigint: true });
    for (const key of ['dev', 'ino', 'size', 'mtimeNs', 'ctimeNs']) assert.equal(after[key], before[key]);
    return JSON.parse(bytes);
  } finally { fs.closeSync(fd); }
}
try {
  const expires = Date.now() + 210_000;
  while (Date.now() < expires) {
    if (owner === undefined && fs.existsSync(ownerFlag)) owner = privateRecord(ownerFlag);
    if (owner !== undefined && processState() === 'T') {
      const names = fs.readdirSync(commandRoot).sort();
      assert.ok(names.length <= 1024);
      if (names.length > 0 && names.every(name => slots.has(name))) {
        const purposes = names.map(name => privateRecord(path.join(commandRoot, name, 'reservation.claim')).purpose);
        assert.ok(purposes.every(purpose => purpose === 'retire'));
        assert.equal(processState(), 'T');
        fs.writeFileSync(receiptPath, JSON.stringify({ protocol: 'issue54-local-retired-owner-observation-v1',
          owner: { pid: owner.pid, startTime: owner.startTime }, commandRoot,
          total: names.length, recognizedRetireSlots: names.length, ordinary: [], unknown: [],
          action: 'SIGKILL exact stopped owner after genuine command retirement; no metadata cleanup' }),
        { mode: 0o600, flag: 'wx' });
        process.kill(owner.pid, 'SIGKILL');
        process.exit(0);
      }
    }
    await new Promise(resolve => setTimeout(resolve, 20));
  }
  throw new Error('bounded fixture observer did not reach the all-retired stopped-owner boundary');
} catch (error) {
  // Clean up only this same positively identified stopped fixture body.
  if (owner !== undefined) {
    try { if (processState() === 'T') process.kill(owner.pid, 'SIGKILL'); } catch { /* identity changed/absent: do not signal */ }
  }
  console.error(error.message);
  process.exitCode = 1;
}
