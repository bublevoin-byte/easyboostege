import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';

import {
  POSIX_RELEASE_MAINTENANCE_ENVIRONMENT,
  bindStagingQuiescentMaintenanceRoot,
  consumePosixReleaseMaintenanceLock,
} from '../../scripts/staging-quiescent-maintenance.js';

// This target is entered only through the real fd8 maintenance launcher.
const authority = process.env[POSIX_RELEASE_MAINTENANCE_ENVIRONMENT];
assert.ok(authority);
const lockPath = fs.readlinkSync('/proc/self/fd/8');
const lockBytes = fs.readFileSync('/proc/self/fd/8');
const record = JSON.parse(lockBytes);
const controlRoots = record.controlRoots.map(({ dev, ino, path }) => ({ dev, ino, path }));
const descriptorStdio = ['pipe', 'pipe', 'pipe', 'ignore', 'ignore', 'ignore', 'ignore', 'ignore', 8];
const unlock = () => spawnSync('/usr/bin/flock', ['--unlock', '8'], { stdio: descriptorStdio });
const consume = () => consumePosixReleaseMaintenanceLock({
  allowedControlRoots: controlRoots,
  environment: { [POSIX_RELEASE_MAINTENANCE_ENVIRONMENT]: authority },
  expectedLockBytes: lockBytes,
  expectedLockPath: lockPath,
});
const recorderPid = () => {
  const fdinfo = fs.readFileSync('/proc/self/fdinfo/8', 'utf8');
  const pid = /(?:^|\n)lock:\s+\d+: FLOCK\s+ADVISORY\s+WRITE\s+(-?\d+)\s/u.exec(fdinfo)?.[1];
  assert.notEqual(pid, undefined, fdinfo);
  return Number(pid);
};
const competingLockStatus = () => spawnSync('/usr/bin/flock', ['--nonblock', lockPath, '/usr/bin/true']).status;

// Replace only this test-owned launcher's existing lock, with a child recorder
// whose lifetime is controlled by a pipe handshake rather than sleeps.
assert.equal(unlock().status, 0);
const recorder = spawn('/usr/bin/python3', ['-u', '-c', [
  'import fcntl, sys',
  'fcntl.flock(8, fcntl.LOCK_EX | fcntl.LOCK_NB)',
  'print("LOCK_HELD", flush=True)',
  'sys.stdin.buffer.read(1)',
].join('\n')], { stdio: descriptorStdio });
const recorderClosed = new Promise((resolve, reject) => {
  recorder.once('error', reject);
  recorder.once('close', (code, signal) => resolve({ code, signal }));
});
try {
  await Promise.race([
    new Promise((resolve) => recorder.stdout.once('data', (chunk) => {
      assert.equal(chunk.toString().trim(), 'LOCK_HELD');
      resolve();
    })),
    recorderClosed.then(() => { throw new Error('recorder exited before lock handshake'); }),
  ]);
  const alivePid = recorderPid();
  assert.equal(alivePid, recorder.pid);
  assert.equal(competingLockStatus(), 1);
  const beforeExit = consume();
  assert.ok(bindStagingQuiescentMaintenanceRoot(beforeExit, controlRoots[0].path));

  recorder.stdin.end();
  assert.deepEqual(await recorderClosed, { code: 0, signal: null });
  const exitedPid = recorderPid();
  assert.ok([0, -1, recorder.pid].includes(exitedPid));
  assert.equal(competingLockStatus(), 1);
  console.log(JSON.stringify({ alivePid, exitedPid, competingLockExit: 1 }));
  const afterExit = consume();
  assert.ok(bindStagingQuiescentMaintenanceRoot(afterExit, controlRoots[0].path));

  assert.equal(unlock().status, 0);
  assert.equal(competingLockStatus(), 0);
  assert.throws(consume, /exclusive lock is not held/u);
  assert.throws(() => bindStagingQuiescentMaintenanceRoot(afterExit, controlRoots[0].path),
    /process-lifetime lock is no longer proven/u);
  console.log(JSON.stringify({
    childAliveAccepted: true, childExitedAccepted: true,
    unlockedRejected: true, retainedAuthorityRejected: true,
  }));
} finally {
  recorder.stdin.end();
  await recorderClosed;
  unlock();
}
