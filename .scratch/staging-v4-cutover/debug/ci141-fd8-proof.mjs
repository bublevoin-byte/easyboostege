// Diagnostic only: observe the existing adjacent fd8 test in a disposable copy.
// No verifier override, production edit or current-launcher acceptance is implied.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

assert.equal(process.platform, 'linux', 'this preflight requires the actual Linux fd8 kernel record');
const repository = fileURLToPath(new URL('../../../', import.meta.url));
const original = fs.readFileSync(path.join(repository, 'test/staging-helper-bundle.test.js'));
const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');
assert.equal(sha256(original), '8a041c8c723a19a6683fa3b260bc9b34dc40a3ff73f9a502b5aef66cefb4dd50');
const source = original.toString('utf8');
const name = 'Linux launcher exports a live fd8 flock proof for the exact canonical maintenance lock';
const start = source.indexOf(`test('${name}',`);
assert.ok(start >= 0 && source.indexOf(`test('${name}',`, start + 1) === -1);
const end = source.indexOf('\ntest(', start + 1);
assert.ok(end > start);
const target = source.slice(start, end);
const boundary = "        'const proof = consumeStagingQuiescentMaintenanceLock({',";
assert.ok(target.includes(boundary));
assert.equal(target.indexOf(boundary), target.lastIndexOf(boundary));
const observation = [
  'const preflightStat = fsSync.fstatSync(8, { bigint: true });',
  "const preflightRows = fsSync.readFileSync('/proc/self/fdinfo/8', 'utf8')",
  "  .split(/\\r?\\n/u).filter((line) => line.trim().startsWith('lock:'))",
  '  .slice(0, 4).map((line) => line.slice(0, 256));',
  'fsSync.appendFileSync(process.env.EASYBOOST_TEST_FD8_PREFLIGHT_FILE,',
  '  `${JSON.stringify({ dev: String(preflightStat.dev), ino: String(preflightStat.ino),',
  '    pid: process.pid, lockRows: preflightRows })}\\n`);',
].map((line) => `        ${JSON.stringify(line)},`).join('\n');
const modifiedTarget = target.replace(boundary, `${observation}\n${boundary}`);
const modified = source.slice(0, start) + modifiedTarget + source.slice(end);
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'easyboost-ci141-fd8-proof-'));
let settled = false;
try {
  fs.mkdirSync(path.join(root, 'test'));
  fs.writeFileSync(path.join(root, 'package.json'), '{"type":"module"}\n');
  fs.symlinkSync(path.join(repository, 'scripts'), path.join(root, 'scripts'), 'dir');
  const copiedTest = path.join(root, 'test/staging-helper-bundle.test.js');
  fs.writeFileSync(copiedTest, modified);
  const observationFile = path.join(root, 'observations.jsonl');
  fs.writeFileSync(observationFile, '', { mode: 0o600, flag: 'wx' });
  const result = spawnSync(process.execPath, [
    '--test', '--test-name-pattern', `^${name}$`, copiedTest,
  ], {
    cwd: repository, encoding: 'utf8', maxBuffer: 64 * 1024,
    timeout: 60_000, killSignal: 'SIGKILL', windowsHide: true,
    env: { ...process.env, TMPDIR: root, EASYBOOST_TEST_FD8_PREFLIGHT_FILE: observationFile },
  });
  settled = result.error === undefined && result.signal === null && Number.isInteger(result.status);
  const bytes = fs.readFileSync(observationFile);
  assert.ok(bytes.length <= 8_192, 'fd8 observation exceeded its bounded output budget');
  const observations = bytes.toString('utf8').trim().split('\n').filter(Boolean).map((line) => {
    const record = JSON.parse(line);
    assert.deepEqual(Object.keys(record).sort(), ['dev', 'ino', 'lockRows', 'pid']);
    assert.match(record.dev, /^\d{1,30}$/u);
    assert.match(record.ino, /^\d{1,30}$/u);
    assert.ok(Number.isSafeInteger(record.pid) && record.pid > 0);
    assert.ok(Array.isArray(record.lockRows) && record.lockRows.length <= 4);
    for (const row of record.lockRows) {
      assert.ok(typeof row === 'string' && row.length <= 256);
      assert.match(row, /^[A-Za-z0-9:\t -]+$/u);
    }
    return record;
  });
  const output = `${result.stdout ?? ''}\n${result.stderr ?? ''}`;
  const counts = {};
  for (const field of ['tests', 'pass', 'fail', 'skipped']) {
    const match = new RegExp(`^# ${field} ([0-9]+)$`, 'mu').exec(output);
    if (match) counts[field] = Number(match[1]);
  }
  const duration = /^# duration_ms ([0-9.]+)$/mu.exec(output);
  console.log(JSON.stringify({
    kind: 'copied-adjacent-fd8-preflight-not-current-launcher-acceptance',
    node: process.versions.node,
    originalTestSha256: sha256(original), modifiedTestSha256: sha256(modified),
    status: result.status, signal: result.signal, errorCode: result.error?.code ?? null,
    exclusiveLockRejected: output.includes('staging maintenance exclusive lock is not held'),
    counts, durationMs: duration ? Number(duration[1]) : null, observations,
    fixtureRetained: !settled,
  }));
  process.exitCode = settled ? result.status : 125;
} finally {
  if (settled) {
    assert.equal(path.dirname(root), path.resolve(os.tmpdir()));
    assert.ok(path.basename(root).startsWith('easyboost-ci141-fd8-proof-'));
    fs.rmSync(root, { recursive: true });
  }
}
