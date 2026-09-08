import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

import { createStagingDeadlineMailbox } from '../scripts/staging-deadline-control.js';
import {
  STAGING_QUIESCENT_MAINTENANCE_DESCRIPTOR,
  STAGING_QUIESCENT_MAINTENANCE_PROTOCOL,
  recoverPosixSessionControl,
} from '../scripts/posix-session-supervisor.js';
import { recoverStagingTransaction } from '../scripts/staging-transaction-supervisor.js';

function maintenanceFixture(root) {
  const identity = fs.statSync(root);
  return {
    authority: Object.freeze({
      descriptor: STAGING_QUIESCENT_MAINTENANCE_DESCRIPTOR,
      lease: 'e'.repeat(64),
      ownerPid: process.pid,
      ownerStartTime: '1',
      protocol: STAGING_QUIESCENT_MAINTENANCE_PROTOCOL,
      rootDev: String(identity.dev),
      rootIno: String(identity.ino),
    }),
    reclaimRetainedEvidence(request) {
      assert.equal(request.root, root);
      if (request.kind === 'QUIESCENT_ABSENCE_PROOF') return true;
      assert.equal(path.dirname(request.container), root);
      fs.rmSync(request.container, { recursive: true });
      return true;
    },
  };
}

// The normal Linux runner's /tmp can be disk-backed, hiding changes to directory
// st_size. This separate test must exercise real tmpfs, not a mocked stat value.
test('transaction recovery settles both handoffs on real Linux tmpfs', {
  skip: process.platform !== 'linux',
}, () => {
  assert.equal(fs.statfsSync('/dev/shm').type, 0x01021994,
    'Linux gate requires /dev/shm backed by tmpfs');
  const temporaryRoot = fs.mkdtempSync('/dev/shm/easyboost-deadline-tmpfs-');
  const deadlineRoot = path.join(temporaryRoot, 'deadline');
  const sessionRoot = path.join(temporaryRoot, 'session');
  const script = path.join(temporaryRoot, 'staging-deploy.sh');
  const args = ['archive', 'sha', 'protocol', 'helper'];
  const key = `${script}:${JSON.stringify(args)}`;
  const deadlineKey = `staging-deadline:${key}`;
  const sessionKey = `staging-transaction:${key}`;
  const sessionDirectory = path.join(sessionRoot,
    createHash('sha256').update(sessionKey).digest('hex'));
  fs.mkdirSync(deadlineRoot, { mode: 0o700 });
  fs.mkdirSync(sessionRoot, { mode: 0o700 });
  try {
    const mailbox = createStagingDeadlineMailbox({
      controlKey: deadlineKey, controlRoot: deadlineRoot, token: 'a'.repeat(64),
    });
    const directory = mailbox.specification.controlDirectory;
    const baselineSize = fs.statSync(directory).size;
    let interrupted;
    assert.throws(() => mailbox.dispose({
      beforeRetirementValidation() { throw new Error('intentional post-claim interruption'); },
    }), (error) => {
      interrupted = error.recoveryAuthority;
      return error.message === 'intentional post-claim interruption'
        && interrupted?.recoveryHandoff !== undefined;
    });
    assert.equal(fs.statSync(directory).size, baselineSize + 20,
      'the actual filesystem must account for the new claim');
    const session = recoverPosixSessionControl({
      controlKey: sessionKey, controlRoot: sessionRoot, permitIncompleteRetirement: true,
      recoveryScope: directory, retire: false,
    });
    let combinedAuthority;
    assert.throws(() => recoverStagingTransaction({
      args, deadlineControlRoot: deadlineRoot, script, sessionControlRoot: sessionRoot,
      recoveryAuthority: {
        deadlineControlDirectory: directory,
        deadlineRetirementAuthority: {
          controlDirectory: directory, tombstone: interrupted.tombstone,
        },
        posixSessionControlDirectory: sessionDirectory,
        posixSessionRecoveryHandoff: session.recoveryHandoff,
        protocol: 'easyboost-staging-transaction-recovery-v1',
      },
    }), (error) => {
      combinedAuthority = error.recoveryAuthority;
      return error.exitCode === 125 && combinedAuthority?.deadlineRecoveryHandoff !== undefined
        && combinedAuthority?.posixSessionRecoveryHandoff !== undefined;
    });
    const result = recoverStagingTransaction({
      args, deadlineControlRoot: deadlineRoot, script, sessionControlRoot: sessionRoot,
      recoveryAuthority: combinedAuthority,
      prepareMaintenance(environment) {
        return {
          bindings: new Map([
            [deadlineRoot, maintenanceFixture(deadlineRoot)],
            [sessionRoot, maintenanceFixture(sessionRoot)],
          ]),
          environment,
        };
      },
    });
    assert.deepEqual(result, {
      deadline: { state: 'disposed' },
      session: { absence: 'absent', state: 'not-created' },
    });
    assert.equal(fs.existsSync(directory), false);
    assert.equal(fs.existsSync(sessionDirectory), false);
    assert.equal(fs.existsSync(interrupted.tombstone), false,
      'retained payload must pass the same binding proof before reclamation');
  } finally {
    assert.equal(path.dirname(temporaryRoot), '/dev/shm');
    fs.rmSync(temporaryRoot, { recursive: true, force: true });
  }
});
