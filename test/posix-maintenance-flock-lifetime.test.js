import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  consumePosixReleaseMaintenanceLock,
  posixReleaseMaintenanceEnvironmentValue,
} from '../scripts/staging-quiescent-maintenance.js';
import {
  createPosixReleaseMaintenanceLauncherInvocation,
  establishPosixReleaseMaintenanceScope,
} from '../scripts/posix-release-maintenance-scope.js';

function procBoundaryFixture(lockInfo) {
  const root = path.resolve('fixture-posix-maintenance');
  const lockPath = path.join(root, 'maintenance.lock');
  const controlRoot = path.join(root, 'controls');
  const lockBytes = Buffer.from('{"fixture":"held-flock"}\n');
  const lockStat = {
    dev: 2049, ino: 101, mode: 0o100600, uid: 1000, nlink: 1, size: lockBytes.length,
    isFile: () => true, isSymbolicLink: () => false,
  };
  const controlStat = {
    dev: 2049, ino: 202, mode: 0o40700, uid: 1000,
    isDirectory: () => true, isSymbolicLink: () => false,
  };
  return {
    allowedControlRoots: [{ dev: '2049', ino: '202', path: controlRoot }],
    environment: {
      EASYBOOST_POSIX_RELEASE_MAINTENANCE_SCOPE: posixReleaseMaintenanceEnvironmentValue(lockBytes),
    },
    expectedLockBytes: lockBytes,
    expectedLockPath: lockPath,
    filesystem: {
      fstatSync(descriptor) {
        assert.equal(descriptor, 8);
        return lockStat;
      },
      lstatSync(entry) {
        if (entry === lockPath) return lockStat;
        assert.equal(entry, controlRoot);
        return controlStat;
      },
    },
    platform: 'linux',
    processId: 4242,
    readDescriptorBytes: () => lockBytes,
    readDescriptorLockInfo: () => lockInfo,
    readProcessStartTime: () => '818181',
    userId: 1000,
  };
}

test('release maintenance accepts an exclusively held descriptor when Linux records PID zero', () => {
  const fixture = procBoundaryFixture('pos:\t0\nlock:\t1: FLOCK ADVISORY WRITE 0 08:01:101 0 EOF\n');
  assert.ok(consumePosixReleaseMaintenanceLock(fixture));
  assert.equal(fixture.environment.EASYBOOST_POSIX_RELEASE_MAINTENANCE_SCOPE, undefined);
});

for (const recorder of ['31337', '-1']) {
  test(`release maintenance preserves accepted recorder ${recorder}`, () => {
    assert.ok(consumePosixReleaseMaintenanceLock(procBoundaryFixture(
      `lock:\t1: FLOCK ADVISORY WRITE ${recorder} 08:01:101 0 EOF\n`,
    )));
  });
}

for (const recorder of ['00', '+0', '-0', '-2', '0.0', '0x0', 'NaN', '1e3']) {
  test(`release maintenance rejects malformed recorder ${recorder}`, () => {
    assert.throws(() => consumePosixReleaseMaintenanceLock(procBoundaryFixture(
      `lock:\t1: FLOCK ADVISORY WRITE ${recorder} 08:01:101 0 EOF\n`,
    )), /exclusive lock is not held/u);
  });
}

for (const [name, lockInfo] of [
  ['unlocked descriptor', 'pos:\t0\nflags:\t0100002\n'],
  ['shared lock', 'lock: 1: FLOCK ADVISORY READ 0 08:01:101 0 EOF'],
  ['POSIX record lock', 'lock: 1: POSIX ADVISORY WRITE 0 08:01:101 0 EOF'],
  ['OFD record lock', 'lock: 1: OFDLCK ADVISORY WRITE 0 08:01:101 0 EOF'],
  ['mandatory lock', 'lock: 1: FLOCK MANDATORY WRITE 0 08:01:101 0 EOF'],
  ['blocked waiter', 'lock: 1: -> FLOCK ADVISORY WRITE 0 08:01:101 0 EOF'],
  ['wrong device', 'lock: 1: FLOCK ADVISORY WRITE 0 08:02:101 0 EOF'],
  ['wrong inode', 'lock: 1: FLOCK ADVISORY WRITE 0 08:01:102 0 EOF'],
  ['nonzero start', 'lock: 1: FLOCK ADVISORY WRITE 0 08:01:101 1 EOF'],
  ['bounded range', 'lock: 1: FLOCK ADVISORY WRITE 0 08:01:101 0 100'],
  ['missing range', 'lock: 1: FLOCK ADVISORY WRITE 0 08:01:101'],
  ['extra field', 'lock: 1: FLOCK ADVISORY WRITE 0 08:01:101 0 EOF extra'],
]) {
  test(`PID zero does not admit a ${name}`, () => {
    assert.throws(() => consumePosixReleaseMaintenanceLock(procBoundaryFixture(lockInfo)),
      /exclusive lock is not held/u);
  });
}

test('PID zero does not waive canonical lock bytes or current-process lifetime', () => {
  const record = 'lock: 1: FLOCK ADVISORY WRITE 0 08:01:101 0 EOF';
  const wrongBytes = procBoundaryFixture(record);
  wrongBytes.readDescriptorBytes = () => Buffer.from('changed');
  assert.throws(() => consumePosixReleaseMaintenanceLock(wrongBytes), /lock file is invalid/u);
  const changedLifetime = procBoundaryFixture(record);
  let reads = 0;
  changedLifetime.readProcessStartTime = () => (++reads === 1 ? '818181' : '919191');
  assert.throws(() => consumePosixReleaseMaintenanceLock(changedLifetime),
    /process-lifetime lock is no longer proven/u);
});

test('real Linux inherited flock survives its recorder child exit but explicit unlock revokes authority', {
  skip: process.platform !== 'linux',
}, () => {
  const checkoutDirectory = fileURLToPath(new URL('..', import.meta.url));
  const temporaryDirectory = fs.mkdtempSync(path.join(os.tmpdir(), 'easyboost-flock-lifetime-'));
  const environment = {
    ...process.env,
    GITHUB_ACTIONS: 'true',
    GITHUB_JOB: 'flock-lifetime',
    GITHUB_RUN_ATTEMPT: '1',
    GITHUB_RUN_ID: '424242',
    RUNNER_TEMP: temporaryDirectory,
  };
  try {
    const descriptor = establishPosixReleaseMaintenanceScope({
      checkoutDirectory, lane: 'aisy-release-e2e', environment,
    });
    const invocation = createPosixReleaseMaintenanceLauncherInvocation(
      descriptor, process.execPath,
      [path.join(checkoutDirectory, 'test/support/posix-maintenance-flock-lifetime.js')],
      { cwd: checkoutDirectory, environment },
    );
    const result = spawnSync(invocation.command, invocation.args, {
      cwd: invocation.cwd, env: invocation.environment, encoding: 'utf8',
      shell: false, timeout: 15000, stdio: ['ignore', 'pipe', 'pipe'],
    });
    assert.equal(result.error, undefined, result.error?.message);
    assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
    const report = JSON.parse(result.stdout.trim().split('\n').at(-1));
    assert.equal(report.childAliveAccepted, true);
    assert.equal(report.childExitedAccepted, true);
    assert.equal(report.unlockedRejected, true);
    assert.equal(report.retainedAuthorityRejected, true);
  } finally {
    fs.rmSync(temporaryDirectory, { recursive: true, force: true });
  }
});
