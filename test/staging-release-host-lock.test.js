import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';

import {
  acquireStagingReleaseHostLock,
  clearStagingReleaseJournal,
  createStagingReleaseJournal,
  deriveStagingReleaseHostLockBinding,
  finalizeStagingReleaseHostLock,
  markStagingReleaseHostLockJournaled,
  publishStagingReleaseJournal,
  recoverStagingReleaseHostLock,
  releaseStagingReleaseHostLock,
  STAGING_RELEASE_HOST_LOCK_CAPABILITY_PROTOCOL,
  STAGING_RELEASE_HOST_LOCK_PROTOCOL,
  STAGING_RELEASE_JOURNAL_PROTOCOL,
  STAGING_RELEASE_JOURNAL_CANDIDATE_PREFIX,
  STAGING_RELEASE_JOURNAL_CANDIDATE_SUFFIX,
  stagingReleaseJournalCandidatePath,
  verifyStagingReleaseHostLock,
} from '../scripts/staging-release-host-lock.js';

const MODULE = fileURLToPath(new URL('../scripts/staging-release-host-lock.js',
  import.meta.url));
const MODULE_URL = pathToFileURL(MODULE).href;
const LINUX = process.platform === 'linux';
const SHA = (character) => character.repeat(64);
const BOOT_A = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
const BOOT_B = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';

function fixture() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'easyboost-release-host-lock-'));
  const appDirectory = path.join(root, 'app');
  fs.mkdirSync(appDirectory, { mode: 0o700 });
  fs.chmodSync(root, 0o700);
  fs.chmodSync(appDirectory, 0o700);
  return Object.freeze({
    appDirectory,
    lockDirectory: path.join(root, 'host-operation.lock'),
    root,
  });
}

function request(current, overrides = {}) {
  return Object.freeze({
    appDirectory: current.appDirectory,
    arguments: [
      path.join(current.root, 'release.tar.gz'),
      SHA('1'),
      'immutable-archive-v4',
      SHA('2'),
    ],
    lockDirectory: current.lockDirectory,
    operation: 'deploy',
    ...overrides,
  });
}

function portableIdentity(stat, preservePermissions = false, forcedPermissions) {
  const directory = stat.isDirectory();
  const bigint = typeof stat.mode === 'bigint';
  const mask = bigint ? 0o777n : 0o777;
  const permissions = forcedPermissions ?? (preservePermissions
    ? Number(stat.mode & mask) : (directory ? 0o700 : 0o600));
  const normalizedMode = (stat.mode & ~mask) | (bigint ? BigInt(permissions) : permissions);
  const userId = typeof process.getuid === 'function' ? process.getuid() : 0;
  return new Proxy(stat, {
    get(target, property) {
      if (property === 'mode') return normalizedMode;
      if (property === 'uid') return bigint ? BigInt(userId) : userId;
      const value = Reflect.get(target, property, target);
      return typeof value === 'function' ? value.bind(target) : value;
    },
  });
}

function portableDependencies(owner, appDirectory) {
  const userId = typeof process.getuid === 'function' ? process.getuid() : 0;
  const filesystem = new Proxy(fs, {
    get(target, property) {
      if (property === 'fsyncSync') return () => {};
      if (property === 'lstatSync') {
        return (candidate, options) => {
          if (/^\/proc\/[1-9][0-9]*$/u.test(candidate)) {
            const pid = Number(candidate.slice('/proc/'.length));
            return {
              dev: options?.bigint ? 1n : 1,
              ino: options?.bigint ? BigInt(pid) : pid,
              isDirectory: () => true,
              isFile: () => false,
              isSymbolicLink: () => false,
              mode: options?.bigint ? 0o40700n : 0o40700,
              uid: options?.bigint ? BigInt(owner.processUserId ?? userId)
                : owner.processUserId ?? userId,
            };
          }
          const forcedPermissions = owner.unsafeModePath === candidate ? 0o644 : undefined;
          return portableIdentity(target.lstatSync(candidate, options), owner.strictModes,
            forcedPermissions);
        };
      }
      if (property === 'fstatSync') {
        return (descriptor, options) => portableIdentity(target.fstatSync(descriptor, options),
          owner.strictModes);
      }
      const value = Reflect.get(target, property, target);
      return typeof value === 'function' ? value.bind(target) : value;
    },
  });
  return Object.freeze({
    descriptorChildPath: (_descriptor, name) => path.join(appDirectory, name),
    descriptorDirectoryPath: (_descriptor, directory) => directory,
    filesystem,
    noReplacePlatform: 'linux',
    readBootId: () => owner.bootId,
    readProcessStat: (pid) => Object.freeze({
      parentPid: 0,
      startTime: pid === process.pid ? owner.startTime : String(pid + 100),
    }),
    runNoReplaceMove: (_executable, args) => {
      const source = args.at(-2);
      const destination = args.at(-1);
      if (fs.existsSync(destination)) {
        return Object.freeze({ status: 1, stderr: 'destination already exists' });
      }
      fs.renameSync(source, destination);
      return Object.freeze({ status: 0 });
    },
    userId,
  });
}

function acquirePortable(specification, owner, extra = {}) {
  return acquireStagingReleaseHostLock({
    ...specification,
    ...portableDependencies(owner, specification.appDirectory),
    ...extra,
    ownerPid: process.pid,
  });
}

function recoverPortable(specification, owner, extra = {}) {
  return recoverStagingReleaseHostLock({
    ...specification,
    ...portableDependencies(owner, specification.appDirectory),
    ...extra,
    ownerPid: process.pid,
  });
}

function publishPortable(capability, owner, journal = {}, extra = {}) {
  return publishStagingReleaseJournal(capability, {
    ...portableDependencies(owner, capability.binding.appDirectory),
    ...journal,
    ...extra,
    ownerPid: process.pid,
  });
}

function clearPortable(capability, owner, extra = {}) {
  return clearStagingReleaseJournal(capability, {
    ...portableDependencies(owner, capability.binding.appDirectory),
    ...extra,
    ownerPid: process.pid,
  });
}

function writeJournal(capability, options = {}) {
  const bytes = createStagingReleaseJournal(capability, options);
  fs.writeFileSync(capability.binding.journalPath, bytes, { mode: 0o600 });
  fs.chmodSync(capability.binding.journalPath, 0o600);
  return bytes;
}

function clearJournal(capability) {
  fs.unlinkSync(capability.binding.journalPath);
}

function assertErrorCode(action, code, exitCode = 70) {
  assert.throws(action, (error) => error?.code === code && error?.exitCode === exitCode);
}

function assertNoLeaseDebris(current) {
  const names = fs.readdirSync(current.root).filter((name) => name !== 'app');
  assert.deepEqual(names, []);
}

function namespaceSnapshot(root) {
  const result = [];
  const visit = (directory, prefix = '') => {
    for (const name of fs.readdirSync(directory).sort()) {
      const file = path.join(directory, name);
      const relative = path.join(prefix, name);
      const stat = fs.lstatSync(file, { bigint: true });
      result.push({
        bytes: stat.isFile() ? fs.readFileSync(file).toString('hex') : null,
        dev: String(stat.dev),
        ino: String(stat.ino),
        relative,
        type: stat.isDirectory() ? 'directory'
          : stat.isSymbolicLink() ? 'symlink' : 'file',
      });
      if (stat.isDirectory()) visit(file, relative);
    }
  };
  visit(root);
  return result;
}

test('binding, journal, phases, and retirement form one exact typed contract', () => {
  const current = fixture();
  const owner = { bootId: BOOT_A, startTime: '1000' };
  const specification = request(current);
  const dependencies = portableDependencies(owner, current.appDirectory);
  try {
    const binding = deriveStagingReleaseHostLockBinding(specification, dependencies);
    assert.equal(binding.operation, 'deploy');
    assert.equal(binding.journalPath,
      path.join(current.appDirectory, '.staging-recovery-required'));
    assert.equal(binding.bundleSha256, SHA('2'));
    assert.match(binding.transactionKeySha256, /^[a-f0-9]{64}$/u);
    assert.match(binding.nonce, /^[a-f0-9]{64}$/u);
    assert.deepEqual(deriveStagingReleaseHostLockBinding(specification, dependencies), binding);

    const acquired = acquirePortable(specification, owner);
    assert.equal(acquired.protocol, STAGING_RELEASE_HOST_LOCK_CAPABILITY_PROTOCOL);
    assert.equal(acquired.phase, 'PRE_JOURNAL');
    assert.equal(JSON.parse(fs.readFileSync(path.join(current.lockDirectory,
      'owner.json'), 'utf8')).protocol, STAGING_RELEASE_HOST_LOCK_PROTOCOL);
    assertErrorCode(() => acquirePortable(specification, owner),
      'HOST_OPERATION_LOCKED', 75);

    const journalBytes = writeJournal(acquired);
    const journal = JSON.parse(journalBytes);
    assert.equal(journal.protocol, STAGING_RELEASE_JOURNAL_PROTOCOL);
    assert.equal(journal.state, 'IN_PROGRESS');
    assert.deepEqual(journal.binding, acquired.binding);

    const journaled = markStagingReleaseHostLockJournaled(acquired, {
      ...dependencies,
      ownerPid: process.pid,
    });
    assert.equal(journaled.phase, 'JOURNALED');
    assert.equal(verifyStagingReleaseHostLock(journaled, {
      ...dependencies,
      ownerPid: process.pid,
    }), true);
    const finalized = finalizeStagingReleaseHostLock(journaled, {
      ...dependencies,
      ownerPid: process.pid,
    });
    assert.equal(finalized.phase, 'FINALIZED');
    const lockBeforeBlockedRelease = fs.lstatSync(current.lockDirectory, { bigint: true });
    const journalBeforeBlockedRelease = fs.readFileSync(finalized.binding.journalPath);
    assertErrorCode(() => releaseStagingReleaseHostLock(finalized, {
      ...dependencies,
      ownerPid: process.pid,
    }), 'STAGING_RELEASE_HOST_LOCK_INVALID');
    assert.equal(String(fs.lstatSync(current.lockDirectory, { bigint: true }).ino),
      String(lockBeforeBlockedRelease.ino));
    assert.deepEqual(fs.readFileSync(finalized.binding.journalPath),
      journalBeforeBlockedRelease);
    clearJournal(finalized);
    assert.equal(releaseStagingReleaseHostLock(finalized, {
      ...dependencies,
      ownerPid: process.pid,
    }), true);
    assertNoLeaseDebris(current);
  } finally {
    fs.rmSync(current.root, { force: true, recursive: true });
  }
});

test('Linux CLI fresh acquire publishes a usable capability', { skip: !LINUX }, () => {
  const current = fixture();
  const specification = request(current);
  try {
    const result = spawnSync(process.execPath, [
      MODULE,
      'acquire',
      specification.lockDirectory,
      String(process.pid),
      specification.appDirectory,
      specification.operation,
      ...specification.arguments,
    ], { encoding: 'utf8' });
    assert.equal(result.status, 0, result.stderr);
    const capability = JSON.parse(result.stdout);
    assert.equal(capability.phase, 'PRE_JOURNAL');
    assert.equal(verifyStagingReleaseHostLock(capability, {
      ownerPid: process.pid,
    }), true);
    assert.equal(releaseStagingReleaseHostLock(capability, {
      ownerPid: process.pid,
    }), true);
    assertNoLeaseDebris(current);
  } finally {
    fs.rmSync(current.root, { force: true, recursive: true });
  }
});

test('journal publication resumes every deterministic durable phase', () => {
  const phases = [
    'after-journal-candidate-create',
    'after-journal-candidate-append',
    'after-journal-candidate-fsync',
    'after-journal-final-link',
    'after-journal-final-directory-fsync',
    'after-journal-candidate-unlink',
    'after-journal-published',
  ];
  for (const phase of phases) {
    const current = fixture();
    const owner = { bootId: BOOT_A, startTime: '1000' };
    try {
      const capability = acquirePortable(request(current), owner);
      const candidatePath = stagingReleaseJournalCandidatePath(capability);
      assert.equal(candidatePath, path.join(current.appDirectory,
        `${STAGING_RELEASE_JOURNAL_CANDIDATE_PREFIX}${capability.binding.nonce}`
          + STAGING_RELEASE_JOURNAL_CANDIDATE_SUFFIX));
      assert.throws(() => publishPortable(capability, owner, {}, {
        afterPhase: (observed) => {
          if (observed === phase) throw new Error(`stop:${phase}`);
        },
      }), new RegExp(`stop:${phase}`, 'u'));
      const published = publishPortable(capability, owner);
      assert.equal(published.state, 'IN_PROGRESS');
      assert.equal(published.candidatePath, candidatePath);
      assert.deepEqual(fs.readFileSync(capability.binding.journalPath),
        createStagingReleaseJournal(capability));
      assert.equal(fs.existsSync(candidatePath), false);
      assert.deepEqual(publishPortable(capability, owner), published);
      const journaled = markStagingReleaseHostLockJournaled(capability, {
        ...portableDependencies(owner, current.appDirectory),
        ownerPid: process.pid,
      });
      const finalized = finalizeStagingReleaseHostLock(journaled, {
        ...portableDependencies(owner, current.appDirectory),
        ownerPid: process.pid,
      });
      clearPortable(finalized, owner);
      releaseStagingReleaseHostLock(finalized, {
        ...portableDependencies(owner, current.appDirectory),
        ownerPid: process.pid,
      });
      assertNoLeaseDebris(current);
    } finally {
      fs.rmSync(current.root, { force: true, recursive: true });
    }
  }
});

test('replayed live capability cannot publish a journal as a non-owner', () => {
  const current = fixture();
  const owner = { bootId: BOOT_A, startTime: '1000' };
  try {
    const capability = acquirePortable(request(current), owner);
    const before = namespaceSnapshot(current.root);
    assertErrorCode(() => publishStagingReleaseJournal(capability, {
      ...portableDependencies(owner, current.appDirectory),
      ownerPid: process.pid + 1,
      state: 'IN_PROGRESS',
    }), 'STAGING_RELEASE_HOST_LOCK_INVALID');
    assert.deepEqual(namespaceSnapshot(current.root), before);
    assert.equal(fs.existsSync(stagingReleaseJournalCandidatePath(capability)), false);
    assert.equal(fs.existsSync(capability.binding.journalPath), false);
    releaseStagingReleaseHostLock(capability, {
      ...portableDependencies(owner, current.appDirectory),
      ownerPid: process.pid,
    });
  } finally {
    fs.rmSync(current.root, { force: true, recursive: true });
  }
});

test('journal candidate blocks cross-binding retirement until exact recovery resumes it', () => {
  for (const phase of [
    'after-journal-candidate-create',
    'after-journal-candidate-append',
    'after-journal-candidate-fsync',
  ]) {
    const current = fixture();
    const owner = { bootId: BOOT_A, startTime: '1000' };
    const first = request(current);
    const second = request(current, {
      arguments: [SHA('3'), 'immutable-archive-v4', SHA('4')],
      operation: 'rollback',
    });
    try {
      const acquired = acquirePortable(first, owner);
      assert.throws(() => publishPortable(acquired, owner, {}, {
        afterPhase: (observed) => {
          if (observed === phase) throw new Error(`stop:${phase}`);
        },
      }), new RegExp(`stop:${phase}`, 'u'));
      owner.startTime = '1001';
      const before = namespaceSnapshot(current.root);
      assertErrorCode(() => acquirePortable(second, owner),
        'STAGING_RELEASE_HOST_LOCK_INVALID');
      assert.deepEqual(namespaceSnapshot(current.root), before);

      const recovered = recoverPortable(first, owner);
      publishPortable(recovered, owner);
      const journaled = markStagingReleaseHostLockJournaled(recovered, {
        ...portableDependencies(owner, current.appDirectory),
        ownerPid: process.pid,
      });
      const finalized = finalizeStagingReleaseHostLock(journaled, {
        ...portableDependencies(owner, current.appDirectory),
        ownerPid: process.pid,
      });
      clearPortable(finalized, owner);
      releaseStagingReleaseHostLock(finalized, {
        ...portableDependencies(owner, current.appDirectory),
        ownerPid: process.pid,
      });
      assertNoLeaseDebris(current);
    } finally {
      fs.rmSync(current.root, { force: true, recursive: true });
    }
  }
});

test('dead PRE recovery rejects foreign or oversized journal candidates without mutation', () => {
  for (const kind of ['wrong-middle', 'oversized']) {
    const current = fixture();
    const owner = { bootId: BOOT_A, startTime: '1000' };
    const specification = request(current);
    try {
      const acquired = acquirePortable(specification, owner);
      const expected = createStagingReleaseJournal(acquired);
      const candidate = stagingReleaseJournalCandidatePath(acquired);
      if (kind === 'wrong-middle') {
        const bytes = Buffer.from(expected.subarray(0, Math.ceil(expected.length / 2)));
        bytes[Math.floor(bytes.length / 2)] ^= 1;
        fs.writeFileSync(candidate, bytes, { mode: 0o600 });
      } else {
        fs.writeFileSync(candidate, Buffer.alloc(17 * 1024, 0x61), { mode: 0o600 });
      }
      fs.chmodSync(candidate, 0o600);
      owner.startTime = '1001';
      const before = namespaceSnapshot(current.root);
      assertErrorCode(() => recoverPortable(specification, owner),
        'STAGING_RELEASE_HOST_LOCK_INVALID');
      assert.deepEqual(namespaceSnapshot(current.root), before, kind);
    } finally {
      fs.rmSync(current.root, { force: true, recursive: true });
    }
  }
});

test('dead-owner recovery adopts PRE while an exact journal hardlink pair is settling', () => {
  for (const phase of [
    'after-journal-final-link',
    'after-journal-final-directory-fsync',
  ]) {
    const current = fixture();
    const owner = { bootId: BOOT_A, startTime: '1000' };
    const specification = request(current);
    try {
      const acquired = acquirePortable(specification, owner);
      assert.throws(() => publishPortable(acquired, owner, {}, {
        afterPhase: (observed) => {
          if (observed === phase) throw new Error(`stop:${phase}`);
        },
      }), new RegExp(`stop:${phase}`, 'u'));
      assert.equal(fs.lstatSync(acquired.binding.journalPath).nlink, 2);
      owner.startTime = '1001';
      const recovered = recoverPortable(specification, owner);
      assert.equal(recovered.phase, 'PRE_JOURNAL');
      publishPortable(recovered, owner);
      assert.equal(fs.lstatSync(recovered.binding.journalPath).nlink, 1);
      const journaled = markStagingReleaseHostLockJournaled(recovered, {
        ...portableDependencies(owner, current.appDirectory),
        ownerPid: process.pid,
      });
      const finalized = finalizeStagingReleaseHostLock(journaled, {
        ...portableDependencies(owner, current.appDirectory),
        ownerPid: process.pid,
      });
      clearPortable(finalized, owner);
      releaseStagingReleaseHostLock(finalized, {
        ...portableDependencies(owner, current.appDirectory),
        ownerPid: process.pid,
      });
      assertNoLeaseDebris(current);
    } finally {
      fs.rmSync(current.root, { force: true, recursive: true });
    }
  }
});

test('journal clear is exact and resumes after unlink, fsync, and absence proof', () => {
  for (const phase of [
    'after-journal-clear-open',
    'after-journal-clear-unlink',
    'after-journal-clear-fsync',
    'after-journal-clear-absence',
  ]) {
    const current = fixture();
    const owner = { bootId: BOOT_A, startTime: '1000' };
    try {
      const acquired = acquirePortable(request(current), owner);
      publishPortable(acquired, owner);
      const journaled = markStagingReleaseHostLockJournaled(acquired, {
        ...portableDependencies(owner, current.appDirectory),
        ownerPid: process.pid,
      });
      const finalized = finalizeStagingReleaseHostLock(journaled, {
        ...portableDependencies(owner, current.appDirectory),
        ownerPid: process.pid,
      });
      assert.throws(() => clearPortable(finalized, owner, {
        afterPhase: (observed) => {
          if (observed === phase) throw new Error(`stop:${phase}`);
        },
      }), new RegExp(`stop:${phase}`, 'u'));
      assert.equal(clearPortable(finalized, owner), true);
      assert.equal(fs.existsSync(finalized.binding.journalPath), false);
      assert.equal(clearPortable(finalized, owner), true);
      releaseStagingReleaseHostLock(finalized, {
        ...portableDependencies(owner, current.appDirectory),
        ownerPid: process.pid,
      });
      assertNoLeaseDebris(current);
    } finally {
      fs.rmSync(current.root, { force: true, recursive: true });
    }
  }
});

test('operation grammar, app journal path, and journal failure are closed schemas', () => {
  const current = fixture();
  const owner = { bootId: BOOT_A, startTime: '1000' };
  try {
    const dependencies = portableDependencies(owner, current.appDirectory);
    assert.throws(() => deriveStagingReleaseHostLockBinding({
      ...request(current),
      arguments: [path.join(current.root, 'archive'), SHA('1'), 'wrong', SHA('2')],
    }, dependencies), /arguments are invalid/u);
    assert.throws(() => deriveStagingReleaseHostLockBinding({
      ...request(current),
      appDirectory: `${current.appDirectory}${path.sep}..${path.sep}app`,
    }, dependencies), /directory is invalid/u);
    const acquired = acquirePortable(request(current), owner);
    assert.throws(() => createStagingReleaseJournal(acquired, {
      failure: { primaryStatus: 1, recoveryStatus: 2, step: 'bad\nstep' },
      state: 'RECOVERY_REQUIRED',
    }), /failure is invalid/u);
    const failure = JSON.parse(createStagingReleaseJournal(acquired, {
      failure: { primaryStatus: 1, recoveryStatus: 2, step: 'docker rollback' },
      state: 'RECOVERY_REQUIRED',
    }));
    assert.deepEqual(failure.binding, acquired.binding);
    assert.equal(failure.state, 'RECOVERY_REQUIRED');
    assert.equal(releaseStagingReleaseHostLock(acquired, {
      ...portableDependencies(owner, current.appDirectory),
      ownerPid: process.pid,
    }), true);
  } finally {
    fs.rmSync(current.root, { force: true, recursive: true });
  }
});

test('journal candidate resumes exact prefix and preserves foreign candidate/final objects', () => {
  {
    const current = fixture();
    const owner = { bootId: BOOT_A, startTime: '1000' };
    try {
      const capability = acquirePortable(request(current), owner);
      const expected = createStagingReleaseJournal(capability);
      const candidate = stagingReleaseJournalCandidatePath(capability);
      fs.writeFileSync(candidate, expected.subarray(0, Math.floor(expected.length / 2)), {
        mode: 0o600,
      });
      fs.chmodSync(candidate, 0o600);
      publishPortable(capability, owner);
      assert.deepEqual(fs.readFileSync(capability.binding.journalPath), expected);
      assert.equal(fs.existsSync(candidate), false);
    } finally {
      fs.rmSync(current.root, { force: true, recursive: true });
    }
  }
  for (const kind of ['candidate-bytes', 'candidate-symlink', 'candidate-hardlink',
    'final-bytes', 'final-hardlink', 'final-mode']) {
    const current = fixture();
    const owner = { bootId: BOOT_A, startTime: '1000' };
    try {
      const capability = acquirePortable(request(current), owner);
      const candidate = stagingReleaseJournalCandidatePath(capability);
      const final = capability.binding.journalPath;
      const expected = createStagingReleaseJournal(capability);
      const foreign = path.join(current.root, `foreign-${kind}`);
      if (kind === 'candidate-bytes') {
        const bytes = Buffer.from(expected);
        bytes[Math.floor(bytes.length / 2)] ^= 1;
        fs.writeFileSync(candidate, bytes, { mode: 0o600 });
      } else if (kind === 'candidate-symlink') {
        fs.mkdirSync(foreign);
        fs.symlinkSync(foreign, candidate, 'junction');
      } else if (kind === 'candidate-hardlink') {
        fs.writeFileSync(candidate, expected, { mode: 0o600 });
        fs.linkSync(candidate, foreign);
      } else if (kind === 'final-bytes') {
        fs.writeFileSync(final, '{"foreign":true}\n', { mode: 0o600 });
      } else if (kind === 'final-hardlink') {
        fs.writeFileSync(final, expected, { mode: 0o600 });
        fs.linkSync(final, foreign);
      } else {
        fs.writeFileSync(final, expected, { mode: 0o600 });
        fs.chmodSync(final, 0o644);
        owner.unsafeModePath = final;
      }
      const before = namespaceSnapshot(current.root);
      assertErrorCode(() => publishPortable(capability, owner),
        'STAGING_RELEASE_HOST_LOCK_INVALID');
      assert.deepEqual(namespaceSnapshot(current.root), before, kind);
    } finally {
      fs.rmSync(current.root, { force: true, recursive: true });
    }
  }
});

test('journal publish and clear detect app-root swaps before destructive path use', {
  skip: process.platform === 'win32',
}, () => {
  {
    const current = fixture();
    const owner = { bootId: BOOT_A, startTime: '1000' };
    try {
      const capability = acquirePortable(request(current), owner);
      const displaced = `${current.appDirectory}.displaced`;
      assertErrorCode(() => publishPortable(capability, owner, {}, {
        afterPhase: (phase) => {
          if (phase !== 'after-journal-candidate-fsync') return;
          fs.renameSync(current.appDirectory, displaced);
          fs.mkdirSync(current.appDirectory, { mode: 0o700 });
          fs.chmodSync(current.appDirectory, 0o700);
        },
      }), 'STAGING_RELEASE_HOST_LOCK_INVALID');
      assert.equal(fs.existsSync(path.join(current.appDirectory,
        '.staging-recovery-required')), false);
      assert.equal(fs.existsSync(path.join(displaced,
        path.basename(stagingReleaseJournalCandidatePath(capability)))), true);
    } finally {
      fs.rmSync(current.root, { force: true, recursive: true });
    }
  }
  {
    const current = fixture();
    const owner = { bootId: BOOT_A, startTime: '1000' };
    try {
      const acquired = acquirePortable(request(current), owner);
      publishPortable(acquired, owner);
      const journaled = markStagingReleaseHostLockJournaled(acquired, {
        ...portableDependencies(owner, current.appDirectory),
        ownerPid: process.pid,
      });
      const finalized = finalizeStagingReleaseHostLock(journaled, {
        ...portableDependencies(owner, current.appDirectory),
        ownerPid: process.pid,
      });
      const displaced = `${current.appDirectory}.displaced`;
      assertErrorCode(() => clearPortable(finalized, owner, {
        afterPhase: (phase) => {
          if (phase !== 'after-journal-clear-open') return;
          fs.renameSync(current.appDirectory, displaced);
          fs.mkdirSync(current.appDirectory, { mode: 0o700 });
          fs.chmodSync(current.appDirectory, 0o700);
        },
      }), 'STAGING_RELEASE_HOST_LOCK_INVALID');
      assert.equal(fs.existsSync(path.join(displaced,
        '.staging-recovery-required')), true);
      assert.equal(fs.existsSync(path.join(current.appDirectory,
        '.staging-recovery-required')), false);
    } finally {
      fs.rmSync(current.root, { force: true, recursive: true });
    }
  }
});

test('clear refuses changed journal authority and unsafe candidate without mutation', () => {
  for (const kind of ['changed-final', 'hardlinked-final', 'candidate-present']) {
    const current = fixture();
    const owner = { bootId: BOOT_A, startTime: '1000' };
    try {
      const acquired = acquirePortable(request(current), owner);
      publishPortable(acquired, owner);
      const journaled = markStagingReleaseHostLockJournaled(acquired, {
        ...portableDependencies(owner, current.appDirectory),
        ownerPid: process.pid,
      });
      const finalized = finalizeStagingReleaseHostLock(journaled, {
        ...portableDependencies(owner, current.appDirectory),
        ownerPid: process.pid,
      });
      if (kind === 'changed-final') {
        fs.unlinkSync(finalized.binding.journalPath);
        fs.writeFileSync(finalized.binding.journalPath,
          createStagingReleaseJournal(finalized, {
            failure: { primaryStatus: 1, recoveryStatus: 2, step: 'changed' },
            state: 'RECOVERY_REQUIRED',
          }), { mode: 0o600 });
      } else if (kind === 'hardlinked-final') {
        fs.linkSync(finalized.binding.journalPath, path.join(current.root, 'foreign-link'));
      } else {
        fs.writeFileSync(stagingReleaseJournalCandidatePath(finalized), 'foreign', {
          mode: 0o600,
        });
      }
      const before = namespaceSnapshot(current.root);
      assertErrorCode(() => clearPortable(finalized, owner),
        'STAGING_RELEASE_HOST_LOCK_INVALID');
      assert.deepEqual(namespaceSnapshot(current.root), before, kind);
    } finally {
      fs.rmSync(current.root, { force: true, recursive: true });
    }
  }
});

test('dead JOURNALED owner cannot adopt a replaced same-binding journal authority', () => {
  const current = fixture();
  const owner = { bootId: BOOT_A, startTime: '1000' };
  const specification = request(current);
  try {
    const acquired = acquirePortable(specification, owner);
    publishPortable(acquired, owner);
    const journaled = markStagingReleaseHostLockJournaled(acquired, {
      ...portableDependencies(owner, current.appDirectory),
      ownerPid: process.pid,
    });
    const replacement = createStagingReleaseJournal(journaled, {
      failure: { primaryStatus: 1, recoveryStatus: 2, step: 'replacement' },
      state: 'RECOVERY_REQUIRED',
    });
    fs.writeFileSync(journaled.binding.journalPath, replacement);
    fs.chmodSync(journaled.binding.journalPath, 0o600);
    owner.startTime = '1001';
    const before = namespaceSnapshot(current.root);
    assertErrorCode(() => recoverPortable(specification, owner),
      'STAGING_RELEASE_HOST_LOCK_INVALID');
    assert.deepEqual(namespaceSnapshot(current.root), before);
  } finally {
    fs.rmSync(current.root, { force: true, recursive: true });
  }
});

test('generic lease ignores cutover released tombstone only while shared journal is absent', () => {
  const current = fixture();
  const owner = { bootId: BOOT_A, startTime: '1000' };
  const tombstone = `${current.lockDirectory}.released.tombstone`;
  try {
    fs.mkdirSync(tombstone, { mode: 0o700 });
    fs.writeFileSync(path.join(tombstone, 'cutover-sentinel'), 'preserve');
    const before = namespaceSnapshot(tombstone);
    const capability = acquirePortable(request(current), owner);
    releaseStagingReleaseHostLock(capability, {
      ...portableDependencies(owner, current.appDirectory),
      ownerPid: process.pid,
    });
    assert.deepEqual(namespaceSnapshot(tombstone), before);

    fs.writeFileSync(path.join(current.appDirectory, '.staging-recovery-required'),
      '{"protocol":"easyboost-staging-cutover-journal-v1"}\n', { mode: 0o600 });
    const occupied = namespaceSnapshot(current.root);
    assertErrorCode(() => acquirePortable(request(current), owner),
      'STAGING_RELEASE_HOST_LOCK_INVALID');
    assert.deepEqual(namespaceSnapshot(current.root), occupied);
  } finally {
    fs.rmSync(current.root, { force: true, recursive: true });
  }
});

test('initial publication is deterministically recoverable after every phase', () => {
  for (const phase of [
    'after-prepared-directory',
    'after-prepared-record',
    'after-published-directory',
  ]) {
    const current = fixture();
    const owner = { bootId: BOOT_A, startTime: '1000' };
    const specification = request(current);
    try {
      assert.throws(() => acquirePortable(specification, owner, {
        afterPhase: (observed) => {
          if (observed === phase) throw new Error(`stop:${phase}`);
        },
      }), new RegExp(`stop:${phase}`, 'u'));
      owner.startTime = '1001';
      const capability = acquirePortable(specification, owner);
      assert.equal(capability.phase, 'PRE_JOURNAL');
      assert.equal(releaseStagingReleaseHostLock(capability, {
        ...portableDependencies(owner, current.appDirectory),
        ownerPid: process.pid,
      }), true);
      assertNoLeaseDebris(current);
    } finally {
      fs.rmSync(current.root, { force: true, recursive: true });
    }
  }
});

test('finalize preserves the exact JOURNALED authority and rejects replacement', () => {
  const current = fixture();
  const owner = { bootId: BOOT_A, startTime: '1000' };
  try {
    const acquired = acquirePortable(request(current), owner);
    publishPortable(acquired, owner);
    const journaled = markStagingReleaseHostLockJournaled(acquired, {
      ...portableDependencies(owner, current.appDirectory),
      ownerPid: process.pid,
    });
    const replacement = createStagingReleaseJournal(journaled, {
      failure: { primaryStatus: 1, recoveryStatus: 2, step: 'replacement' },
      state: 'RECOVERY_REQUIRED',
    });
    const replacementPath = path.join(current.appDirectory, 'replacement.tmp');
    fs.writeFileSync(replacementPath, replacement, { mode: 0o600 });
    fs.chmodSync(replacementPath, 0o600);
    fs.unlinkSync(journaled.binding.journalPath);
    fs.renameSync(replacementPath, journaled.binding.journalPath);
    const before = namespaceSnapshot(current.root);
    assertErrorCode(() => finalizeStagingReleaseHostLock(journaled, {
      ...portableDependencies(owner, current.appDirectory),
      ownerPid: process.pid,
    }), 'STAGING_RELEASE_HOST_LOCK_INVALID');
    assert.deepEqual(namespaceSnapshot(current.root), before);
  } finally {
    fs.rmSync(current.root, { force: true, recursive: true });
  }
});

test('same-boot PID reuse is dead, exact recovery append-adopts, and never removes canonical lock', () => {
  for (const phase of [
    'after-claim-prepared',
    'after-claim-linked',
    'after-claim-source-cleanup',
    'after-claim-durable',
  ]) {
    const current = fixture();
    const owner = { bootId: BOOT_A, startTime: '1000' };
    const specification = request(current);
    try {
      const acquired = acquirePortable(specification, owner);
      writeJournal(acquired);
      const journaled = markStagingReleaseHostLockJournaled(acquired, {
        ...portableDependencies(owner, current.appDirectory),
        ownerPid: process.pid,
      });
      assert.equal(journaled.phase, 'JOURNALED');
      owner.startTime = '1001';
      assert.throws(() => recoverPortable(specification, owner, {
        afterPhase: (observed) => {
          if (observed !== phase) return;
          assert.equal(fs.lstatSync(current.lockDirectory).isDirectory(), true);
          throw new Error(`stop:${phase}`);
        },
      }), new RegExp(`stop:${phase}`, 'u'));
      assert.equal(fs.lstatSync(current.lockDirectory).isDirectory(), true);
      owner.startTime = '1002';
      const recovered = recoverPortable(specification, owner);
      assert.equal(recovered.phase, 'JOURNALED');
      assert.equal(recovered.owner.startTime, '1002');
      const finalized = finalizeStagingReleaseHostLock(recovered, {
        ...portableDependencies(owner, current.appDirectory),
        ownerPid: process.pid,
      });
      clearJournal(finalized);
      releaseStagingReleaseHostLock(finalized, {
        ...portableDependencies(owner, current.appDirectory),
        ownerPid: process.pid,
      });
      assertNoLeaseDebris(current);
    } finally {
      fs.rmSync(current.root, { force: true, recursive: true });
    }
  }
});

test('FINALIZED recovery remains exclusive across durable journal clear', () => {
  const current = fixture();
  const owner = { bootId: BOOT_A, startTime: '1000' };
  const specification = request(current);
  try {
    const acquired = acquirePortable(specification, owner);
    writeJournal(acquired);
    const journaled = markStagingReleaseHostLockJournaled(acquired, {
      ...portableDependencies(owner, current.appDirectory),
      ownerPid: process.pid,
    });
    const finalized = finalizeStagingReleaseHostLock(journaled, {
      ...portableDependencies(owner, current.appDirectory),
      ownerPid: process.pid,
    });
    clearJournal(finalized);
    owner.startTime = '1001';
    const recovered = recoverPortable(specification, owner, {
      afterPhase: (phase) => {
        if (phase.startsWith('after-claim')) {
          assert.equal(fs.lstatSync(current.lockDirectory).isDirectory(), true);
        }
      },
    });
    assert.equal(recovered.phase, 'FINALIZED');
    assertErrorCode(() => acquirePortable(request(current, {
      arguments: [SHA('3'), 'immutable-archive-v4', SHA('4')],
      operation: 'rollback',
    }), owner), 'STAGING_RELEASE_HOST_LOCK_INVALID');
    releaseStagingReleaseHostLock(recovered, {
      ...portableDependencies(owner, current.appDirectory),
      ownerPid: process.pid,
    });
    assertNoLeaseDebris(current);
  } finally {
    fs.rmSync(current.root, { force: true, recursive: true });
  }
});

test('dead PRE_JOURNAL can be adopted or retired, but live and journaled locks block', () => {
  const current = fixture();
  const owner = { bootId: BOOT_A, startTime: '1000' };
  const first = request(current);
  const second = request(current, {
    arguments: [SHA('3'), 'immutable-archive-v4', SHA('4')],
    operation: 'rollback',
  });
  try {
    const acquired = acquirePortable(first, owner);
    assertErrorCode(() => recoverPortable(first, owner), 'HOST_OPERATION_LOCKED', 75);
    assertErrorCode(() => acquirePortable(second, owner),
      'STAGING_RELEASE_HOST_LOCK_INVALID');

    owner.startTime = '1001';
    const adopted = recoverPortable(first, owner);
    assert.equal(adopted.owner.startTime, '1001');
    assert.equal(releaseStagingReleaseHostLock(adopted, {
      ...portableDependencies(owner, current.appDirectory),
      ownerPid: process.pid,
    }), true);

    owner.startTime = '1002';
    acquirePortable(first, owner);
    owner.startTime = '1003';
    const replacement = acquirePortable(second, owner);
    assert.equal(replacement.binding.operation, 'rollback');
    writeJournal(replacement);
    const journaled = markStagingReleaseHostLockJournaled(replacement, {
      ...portableDependencies(owner, current.appDirectory),
      ownerPid: process.pid,
    });
    owner.startTime = '1004';
    assertErrorCode(() => acquirePortable(first, owner),
      'STAGING_RELEASE_HOST_LOCK_INVALID');
    const recovered = recoverPortable(second, owner);
    const finalized = finalizeStagingReleaseHostLock(recovered, {
      ...portableDependencies(owner, current.appDirectory),
      ownerPid: process.pid,
    });
    clearJournal(finalized);
    releaseStagingReleaseHostLock(finalized, {
      ...portableDependencies(owner, current.appDirectory),
      ownerPid: process.pid,
    });
  } finally {
    fs.rmSync(current.root, { force: true, recursive: true });
  }
});

test('cross-binding retirement proves and removes an abandoned claim candidate', () => {
  const current = fixture();
  const owner = { bootId: BOOT_A, startTime: '1000' };
  let specification = request(current);
  try {
    let capability = acquirePortable(specification, owner);
    for (let index = 1; index <= 6; index += 1) {
      owner.startTime = String(1000 + index * 2 - 1);
      assert.throws(() => recoverPortable(specification, owner, {
        afterPhase: (observed) => {
          if (observed === 'after-claim-prepared') throw new Error('stop:claim');
        },
      }), /stop:claim/u);
      owner.startTime = String(1000 + index * 2);
      specification = request(current, {
        arguments: [index.toString(16).repeat(64), 'immutable-archive-v4', SHA('f')],
        operation: 'rollback',
      });
      capability = acquirePortable(specification, owner);
      const debris = fs.readdirSync(current.root)
        .filter((name) => name.startsWith('host-operation.lock.claim-'));
      assert.deepEqual(debris, []);
      if (index === 6) {
        releaseStagingReleaseHostLock(capability, {
          ...portableDependencies(owner, current.appDirectory),
          ownerPid: process.pid,
        });
      }
    }
    assertNoLeaseDebris(current);
  } finally {
    fs.rmSync(current.root, { force: true, recursive: true });
  }
});

test('maximum readable chain rejects the next transition before any namespace mutation', () => {
  const current = fixture();
  const owner = { bootId: BOOT_A, startTime: '1000' };
  const specification = request(current);
  try {
    let capability = acquirePortable(specification, owner);
    for (let index = 1; index < 32; index += 1) {
      owner.startTime = String(1000 + index);
      capability = recoverPortable(specification, owner);
    }
    const before = namespaceSnapshot(current.root);
    owner.startTime = '2000';
    assertErrorCode(() => recoverPortable(specification, owner),
      'STAGING_RELEASE_HOST_LOCK_INVALID');
    assert.deepEqual(namespaceSnapshot(current.root), before);
    owner.startTime = capability.owner.startTime;
    assert.equal(verifyStagingReleaseHostLock(capability, {
      ...portableDependencies(owner, current.appDirectory),
      ownerPid: process.pid,
    }), true);
    releaseStagingReleaseHostLock(capability, {
      ...portableDependencies(owner, current.appDirectory),
      ownerPid: process.pid,
    });
    assertNoLeaseDebris(current);
  } finally {
    fs.rmSync(current.root, { force: true, recursive: true });
  }
});

test('app-root inode replacement fails closed and preserves the lease', () => {
  const current = fixture();
  const owner = { bootId: BOOT_A, startTime: '1000' };
  const specification = request(current);
  try {
    const capability = acquirePortable(specification, owner);
    const lockBefore = fs.lstatSync(current.lockDirectory, { bigint: true });
    const displaced = `${current.appDirectory}.displaced`;
    fs.renameSync(current.appDirectory, displaced);
    fs.mkdirSync(current.appDirectory, { mode: 0o700 });
    fs.chmodSync(current.appDirectory, 0o700);
    assertErrorCode(() => verifyStagingReleaseHostLock(capability, {
      ...portableDependencies(owner, current.appDirectory),
      ownerPid: process.pid,
    }), 'STAGING_RELEASE_HOST_LOCK_INVALID');
    owner.startTime = '1001';
    assertErrorCode(() => recoverPortable(specification, owner),
      'STAGING_RELEASE_HOST_LOCK_INVALID');
    const lockAfter = fs.lstatSync(current.lockDirectory, { bigint: true });
    assert.equal(String(lockAfter.ino), String(lockBefore.ino));
    assert.equal(fs.lstatSync(displaced).isDirectory(), true);
  } finally {
    fs.rmSync(current.root, { force: true, recursive: true });
  }
});

test('foreign process uid fails closed instead of retiring a dead-looking owner', () => {
  const current = fixture();
  const owner = { bootId: BOOT_A, startTime: '1000' };
  const specification = request(current);
  try {
    acquirePortable(specification, owner);
    const before = namespaceSnapshot(current.root);
    owner.processUserId = (typeof process.getuid === 'function' ? process.getuid() : 0) + 1;
    assertErrorCode(() => recoverPortable(specification, owner),
      'STAGING_RELEASE_HOST_LOCK_INVALID');
    assert.deepEqual(namespaceSnapshot(current.root), before);
  } finally {
    fs.rmSync(current.root, { force: true, recursive: true });
  }
});

test('release retirement resumes every durable boundary with O(1) bounded debris', () => {
  for (const phase of [
    'after-retirement-record',
    'after-retirement-link',
    'after-retiring-directory',
    'after-retirement-claim-unlink',
    'after-retirement-marker-unlink',
    'after-retirement-directory-removal',
    'after-retirement-authority-removal',
  ]) {
    const current = fixture();
    const owner = { bootId: BOOT_A, startTime: '1000' };
    const specification = request(current);
    try {
      const capability = acquirePortable(specification, owner);
      assert.throws(() => releaseStagingReleaseHostLock(capability, {
        ...portableDependencies(owner, current.appDirectory),
        afterPhase: (observed) => {
          if (observed === phase) throw new Error(`stop:${phase}`);
        },
        ownerPid: process.pid,
      }), new RegExp(`stop:${phase}`, 'u'));
      const entries = fs.readdirSync(current.root).filter((name) => name !== 'app');
      assert.ok(entries.length <= 2, `unbounded retirement state: ${entries.join(', ')}`);
      if (phase !== 'after-retirement-authority-removal') {
        assert.equal(releaseStagingReleaseHostLock(capability, {
          ...portableDependencies(owner, current.appDirectory),
          ownerPid: process.pid,
        }), true);
      }
      assertNoLeaseDebris(current);
    } finally {
      fs.rmSync(current.root, { force: true, recursive: true });
    }
  }
});

test('foreign file, symlink, hardlink, malformed record, and journal are preserved', () => {
  {
    const current = fixture();
    const owner = { bootId: BOOT_A, startTime: '1000' };
    try {
      const bytes = Buffer.from('foreign\n');
      fs.writeFileSync(current.lockDirectory, bytes);
      const before = fs.lstatSync(current.lockDirectory, { bigint: true });
      assertErrorCode(() => acquirePortable(request(current), owner),
        'STAGING_RELEASE_HOST_LOCK_INVALID');
      const after = fs.lstatSync(current.lockDirectory, { bigint: true });
      assert.equal(String(after.ino), String(before.ino));
      assert.deepEqual(fs.readFileSync(current.lockDirectory), bytes);
    } finally {
      fs.rmSync(current.root, { force: true, recursive: true });
    }
  }
  {
    const current = fixture();
    const owner = { bootId: BOOT_A, startTime: '1000' };
    const target = path.join(current.root, 'foreign');
    try {
      fs.mkdirSync(target);
      fs.symlinkSync(target, current.lockDirectory, 'junction');
      assertErrorCode(() => acquirePortable(request(current), owner),
        'STAGING_RELEASE_HOST_LOCK_INVALID');
      assert.equal(fs.lstatSync(current.lockDirectory).isSymbolicLink(), true);
    } finally {
      fs.rmSync(current.root, { force: true, recursive: true });
    }
  }
  {
    const current = fixture();
    const owner = { bootId: BOOT_A, startTime: '1000' };
    try {
      const acquired = acquirePortable(request(current), owner);
      const ownerFile = path.join(current.lockDirectory, 'owner.json');
      const foreign = path.join(current.root, 'foreign-owner-link');
      fs.linkSync(ownerFile, foreign);
      const before = fs.lstatSync(foreign, { bigint: true });
      assertErrorCode(() => verifyStagingReleaseHostLock(acquired, {
        ...portableDependencies(owner, current.appDirectory),
        ownerPid: process.pid,
      }), 'STAGING_RELEASE_HOST_LOCK_INVALID');
      assert.equal(String(fs.lstatSync(foreign, { bigint: true }).ino), String(before.ino));
    } finally {
      fs.rmSync(current.root, { force: true, recursive: true });
    }
  }
  {
    const current = fixture();
    const owner = { bootId: BOOT_A, startTime: '1000' };
    try {
      const acquired = acquirePortable(request(current), owner);
      fs.writeFileSync(acquired.binding.journalPath, '{"foreign":true}\n', { mode: 0o600 });
      const bytes = fs.readFileSync(acquired.binding.journalPath);
      owner.startTime = '1001';
      assertErrorCode(() => recoverPortable(request(current), owner),
        'STAGING_RELEASE_HOST_LOCK_INVALID');
      assert.deepEqual(fs.readFileSync(acquired.binding.journalPath), bytes);
      assert.equal(fs.lstatSync(current.lockDirectory).isDirectory(), true);
    } finally {
      fs.rmSync(current.root, { force: true, recursive: true });
    }
  }
});

test('bounded descriptor inventories reject excessive and control-name state without mutation', () => {
  const unsafeName = process.platform === 'win32' ? 'я'.repeat(128) : 'foreign\nname';
  {
    const current = fixture();
    const owner = { bootId: BOOT_A, startTime: '1000' };
    try {
      const capability = acquirePortable(request(current), owner);
      for (let index = 0; index < 40; index += 1) {
        fs.writeFileSync(path.join(current.lockDirectory, `foreign-${index}`), `v${index}`);
      }
      const before = namespaceSnapshot(current.root);
      assertErrorCode(() => verifyStagingReleaseHostLock(capability, {
        ...portableDependencies(owner, current.appDirectory),
        ownerPid: process.pid,
      }), 'STAGING_RELEASE_HOST_LOCK_INVALID');
      assert.deepEqual(namespaceSnapshot(current.root), before);
    } finally {
      fs.rmSync(current.root, { force: true, recursive: true });
    }
  }
  {
    const current = fixture();
    const owner = { bootId: BOOT_A, startTime: '1000' };
    const preparing = `${current.lockDirectory}.preparing`;
    try {
      fs.mkdirSync(preparing, { mode: 0o700 });
      fs.writeFileSync(path.join(preparing, unsafeName), 'preserve');
      const before = namespaceSnapshot(current.root);
      assertErrorCode(() => acquirePortable(request(current), owner),
        'STAGING_RELEASE_HOST_LOCK_INVALID');
      assert.deepEqual(namespaceSnapshot(current.root), before);
    } finally {
      fs.rmSync(current.root, { force: true, recursive: true });
    }
  }
  {
    const current = fixture();
    const owner = { bootId: BOOT_A, startTime: '1000' };
    const specification = request(current);
    try {
      const capability = acquirePortable(specification, owner);
      owner.startTime = '1001';
      assert.throws(() => recoverPortable(specification, owner, {
        afterPhase: (observed) => {
          if (observed === 'after-claim-prepared') throw new Error('stop:claim');
        },
      }), /stop:claim/u);
      const candidate = `${current.lockDirectory}.claim-${capability.claimSha256}.preparing`;
      fs.writeFileSync(path.join(candidate, unsafeName), 'preserve');
      const before = namespaceSnapshot(current.root);
      owner.startTime = '1002';
      assertErrorCode(() => recoverPortable(specification, owner),
        'STAGING_RELEASE_HOST_LOCK_INVALID');
      assert.deepEqual(namespaceSnapshot(current.root), before);
    } finally {
      fs.rmSync(current.root, { force: true, recursive: true });
    }
  }
  {
    const current = fixture();
    const owner = { bootId: BOOT_A, startTime: '1000' };
    const specification = request(current);
    try {
      const capability = acquirePortable(specification, owner);
      assert.throws(() => releaseStagingReleaseHostLock(capability, {
        ...portableDependencies(owner, current.appDirectory),
        afterPhase: (observed) => {
          if (observed === 'after-retiring-directory') throw new Error('stop:retiring');
        },
        ownerPid: process.pid,
      }), /stop:retiring/u);
      const retiring = `${current.lockDirectory}.retiring`;
      fs.writeFileSync(path.join(retiring, unsafeName), 'preserve');
      const before = namespaceSnapshot(current.root);
      assertErrorCode(() => releaseStagingReleaseHostLock(capability, {
        ...portableDependencies(owner, current.appDirectory),
        ownerPid: process.pid,
      }), 'STAGING_RELEASE_HOST_LOCK_INVALID');
      assert.deepEqual(namespaceSnapshot(current.root), before);
    } finally {
      fs.rmSync(current.root, { force: true, recursive: true });
    }
  }
});

const ACQUIRE_AND_HOLD_WORKER = String.raw`
const lock = await import(process.argv[1]);
const request = JSON.parse(process.argv[2]);
const mode = process.argv[3];
const capability = lock.acquireStagingReleaseHostLock({
  ...request,
  ownerPid: process.pid,
});
if (mode === 'journaled') {
  const fs = await import('node:fs');
  fs.writeFileSync(capability.binding.journalPath,
    lock.createStagingReleaseJournal(capability), { mode: 0o600 });
  const journaled = lock.markStagingReleaseHostLockJournaled(capability, {
    ownerPid: process.pid,
  });
  process.stdout.write(JSON.stringify(journaled) + '\n');
} else {
  process.stdout.write(JSON.stringify(capability) + '\n');
}
setInterval(() => {}, 1000);
`;

const RECOVERY_CONTENDER_WORKER = String.raw`
const lock = await import(process.argv[1]);
const request = JSON.parse(process.argv[2]);
try {
  lock.recoverStagingReleaseHostLock({ ...request, ownerPid: process.pid });
  process.exit(93);
} catch (error) {
  process.stderr.write(String(error?.message || error) + '\n');
  process.exit(Number.isInteger(error?.exitCode) ? error.exitCode : 70);
}
`;

const RECOVERY_PHASE_WORKER = String.raw`
const { spawnSync } = await import('node:child_process');
const fs = await import('node:fs');
const { fileURLToPath } = await import('node:url');
const lock = await import(process.argv[1]);
const request = JSON.parse(process.argv[2]);
const phase = process.argv[3];
const contenderSource = process.argv[4];
const afterPhase = (observed) => {
  if (observed !== phase) return;
  if (!fs.lstatSync(request.lockDirectory).isDirectory()) process.exit(91);
  const competitor = spawnSync(process.execPath, [
    '--input-type=module', '-e', contenderSource,
    process.argv[1], JSON.stringify(request),
  ]);
  if (competitor.status !== 75) process.exit(92);
  process.kill(process.pid, 'SIGKILL');
};
lock.recoverStagingReleaseHostLock({
  ...request,
  afterPhase,
  ownerPid: process.pid,
});
process.exit(93);
`;

const GENERIC_PHASE_WORKER = String.raw`
const lock = await import(process.argv[1]);
const request = JSON.parse(process.argv[2]);
const phase = process.argv[3];
const mode = process.argv[4];
const ownerPid = process.argv[5] === 'self' ? process.pid : Number(process.argv[5]);
const afterPhase = (observed) => {
  if (observed === phase) process.kill(process.pid, 'SIGKILL');
};
const capability = lock.acquireStagingReleaseHostLock({
  ...request,
  afterPhase,
  ownerPid,
});
if (mode === 'release') {
  lock.releaseStagingReleaseHostLock(capability, { afterPhase, ownerPid });
}
process.stdout.write(JSON.stringify(capability) + '\n');
`;

const ACQUIRE_RELEASE_WORKER = String.raw`
const lock = await import(process.argv[1]);
const request = JSON.parse(process.argv[2]);
const capability = lock.acquireStagingReleaseHostLock({ ...request, ownerPid: process.pid });
lock.releaseStagingReleaseHostLock(capability, { ownerPid: process.pid });
process.stdout.write('released\n');
`;

const JOURNAL_PHASE_WORKER = String.raw`
const lock = await import(process.argv[1]);
const capability = JSON.parse(process.argv[2]);
const phase = process.argv[3];
const ownerPid = Number(process.argv[4]);
lock.publishStagingReleaseJournal(capability, {
  afterPhase: (observed) => {
    if (observed === phase) process.kill(process.pid, 'SIGKILL');
  },
  ownerPid,
  state: 'IN_PROGRESS',
});
process.exit(93);
`;

const CLEAR_PHASE_WORKER = String.raw`
const lock = await import(process.argv[1]);
const capability = JSON.parse(process.argv[2]);
const phase = process.argv[3];
const ownerPid = Number(process.argv[4]);
lock.clearStagingReleaseJournal(capability, {
  afterPhase: (observed) => {
    if (observed === phase) process.kill(process.pid, 'SIGKILL');
  },
  ownerPid,
});
process.exit(93);
`;

const NONOWNER_PUBLISH_WRAPPER = String.raw`
const { spawnSync } = await import('node:child_process');
const modulePath = process.argv[1];
const capability = process.argv[2];
const result = spawnSync(process.execPath, [
  modulePath, 'publish-journal', String(process.pid), capability, 'IN_PROGRESS',
], { encoding: 'utf8' });
process.stdout.write(result.stdout || '');
process.stderr.write(result.stderr || '');
process.exit(result.status ?? 70);
`;

const ACQUIRE_PUBLISH_DEATH_WORKER = String.raw`
const lock = await import(process.argv[1]);
const request = JSON.parse(process.argv[2]);
const phase = process.argv[3];
const capability = lock.acquireStagingReleaseHostLock({
  ...request,
  ownerPid: process.pid,
});
lock.publishStagingReleaseJournal(capability, {
  afterPhase: (observed) => {
    if (observed === phase) process.kill(process.pid, 'SIGKILL');
  },
  ownerPid: process.pid,
});
process.exit(93);
`;

const RECOVER_FINALIZE_RELEASE_WORKER = String.raw`
const fs = await import('node:fs');
const lock = await import(process.argv[1]);
const request = JSON.parse(process.argv[2]);
const capability = lock.recoverStagingReleaseHostLock({
  ...request,
  ownerPid: process.pid,
});
const finalized = capability.phase === 'JOURNALED'
  ? lock.finalizeStagingReleaseHostLock(capability, { ownerPid: process.pid })
  : capability;
if (fs.existsSync(finalized.binding.journalPath)) {
  fs.unlinkSync(finalized.binding.journalPath);
}
lock.releaseStagingReleaseHostLock(finalized, { ownerPid: process.pid });
process.stdout.write('released\n');
`;

function waitForLine(stream) {
  return new Promise((resolve, reject) => {
    let buffered = '';
    const onData = (chunk) => {
      buffered += chunk;
      const newline = buffered.indexOf('\n');
      if (newline < 0) return;
      stream.off('data', onData);
      resolve(buffered.slice(0, newline));
    };
    stream.on('data', onData);
    stream.once('error', reject);
  });
}

test('Linux SIGKILL journal recovery keeps canonical lock continuously held', {
  skip: !LINUX,
}, async () => {
  for (const phase of [
    'after-claim-prepared',
    'after-claim-linked',
    'after-claim-source-cleanup',
    'after-claim-durable',
  ]) {
    const current = fixture();
    const specification = request(current);
    let live;
    try {
      live = spawn(process.execPath, [
        '--input-type=module', '-e', ACQUIRE_AND_HOLD_WORKER,
        MODULE_URL, JSON.stringify(specification), 'journaled',
      ], { stdio: ['ignore', 'pipe', 'pipe'] });
      await waitForLine(live.stdout);
      live.kill('SIGKILL');
      await new Promise((resolve) => live.once('exit', resolve));

      const killed = spawnSync(process.execPath, [
        '--input-type=module', '-e', RECOVERY_PHASE_WORKER,
        MODULE_URL, JSON.stringify(specification), phase, RECOVERY_CONTENDER_WORKER,
      ], { encoding: 'utf8' });
      assert.equal(killed.status, null, killed.stderr);
      assert.equal(killed.signal, 'SIGKILL', killed.stderr);
      assert.equal(fs.lstatSync(current.lockDirectory).isDirectory(), true);

      const completed = spawnSync(process.execPath, [
        '--input-type=module', '-e', RECOVER_FINALIZE_RELEASE_WORKER,
        MODULE_URL, JSON.stringify(specification),
      ], { encoding: 'utf8' });
      assert.equal(completed.status, 0, completed.stderr);
      assert.equal(completed.stdout, 'released\n');
      assertNoLeaseDebris(current);
    } finally {
      if (live?.exitCode === null) live.kill('SIGKILL');
      fs.rmSync(current.root, { force: true, recursive: true });
    }
  }
});

test('Linux SIGKILL initial and post-journal-clear retirement boundaries converge', {
  skip: !LINUX,
}, () => {
  for (const [mode, phases] of [
    ['acquire', [
      'after-prepared-directory',
      'after-prepared-record',
      'after-published-directory',
    ]],
    ['release', [
      'after-retirement-record',
      'after-retirement-link',
      'after-retiring-directory',
      'after-retirement-claim-unlink',
      'after-retirement-marker-unlink',
      'after-retirement-directory-removal',
      'after-retirement-authority-removal',
    ]],
  ]) {
    for (const phase of phases) {
      const current = fixture();
      const specification = request(current);
      try {
        const killed = spawnSync(process.execPath, [
          '--input-type=module', '-e', GENERIC_PHASE_WORKER,
          MODULE_URL, JSON.stringify(specification), phase, mode, 'self',
        ], { encoding: 'utf8' });
        assert.equal(killed.status, null, killed.stderr);
        assert.equal(killed.signal, 'SIGKILL', killed.stderr);
        const completed = spawnSync(process.execPath, [
          '--input-type=module', '-e', ACQUIRE_RELEASE_WORKER,
          MODULE_URL, JSON.stringify(specification),
        ], { encoding: 'utf8' });
        assert.equal(completed.status, 0, completed.stderr);
        assert.equal(completed.stdout, 'released\n');
        assertNoLeaseDebris(current);
      } finally {
        fs.rmSync(current.root, { force: true, recursive: true });
      }
    }
  }
});

test('Linux killed helper resumes exact live-owner initial candidate', {
  skip: !LINUX,
}, () => {
  for (const phase of ['after-prepared-directory', 'after-prepared-record']) {
    const current = fixture();
    const specification = request(current);
    try {
      const killed = spawnSync(process.execPath, [
        '--input-type=module', '-e', GENERIC_PHASE_WORKER,
        MODULE_URL, JSON.stringify(specification), phase, 'acquire', String(process.pid),
      ], { encoding: 'utf8' });
      assert.equal(killed.status, null, killed.stderr);
      assert.equal(killed.signal, 'SIGKILL', killed.stderr);
      const resumed = spawnSync(process.execPath, [
        MODULE,
        'acquire',
        specification.lockDirectory,
        String(process.pid),
        specification.appDirectory,
        specification.operation,
        ...specification.arguments,
      ], { encoding: 'utf8' });
      assert.equal(resumed.status, 0, resumed.stderr);
      const capability = JSON.parse(resumed.stdout);
      assert.equal(releaseStagingReleaseHostLock(capability, {
        ownerPid: process.pid,
      }), true);
      assertNoLeaseDebris(current);
    } finally {
      fs.rmSync(current.root, { force: true, recursive: true });
    }
  }
});

test('Linux journal publish and clear survive SIGKILL at every durable phase', {
  skip: !LINUX,
}, () => {
  for (const phase of [
    'after-journal-candidate-create',
    'after-journal-candidate-append',
    'after-journal-candidate-fsync',
    'after-journal-final-link',
    'after-journal-final-directory-fsync',
    'after-journal-candidate-unlink',
    'after-journal-published',
  ]) {
    const current = fixture();
    try {
      const capability = acquireStagingReleaseHostLock({
        ...request(current), ownerPid: process.pid,
      });
      const killed = spawnSync(process.execPath, [
        '--input-type=module', '-e', JOURNAL_PHASE_WORKER,
        MODULE_URL, JSON.stringify(capability), phase, String(process.pid),
      ], { encoding: 'utf8' });
      assert.equal(killed.status, null, killed.stderr);
      assert.equal(killed.signal, 'SIGKILL', killed.stderr);
      publishStagingReleaseJournal(capability, { ownerPid: process.pid });
      const journaled = markStagingReleaseHostLockJournaled(capability, {
        ownerPid: process.pid,
      });
      const finalized = finalizeStagingReleaseHostLock(journaled, {
        ownerPid: process.pid,
      });
      clearStagingReleaseJournal(finalized, { ownerPid: process.pid });
      releaseStagingReleaseHostLock(finalized, { ownerPid: process.pid });
      assertNoLeaseDebris(current);
    } finally {
      fs.rmSync(current.root, { force: true, recursive: true });
    }
  }
  for (const phase of [
    'after-journal-clear-open',
    'after-journal-clear-unlink',
    'after-journal-clear-fsync',
    'after-journal-clear-absence',
  ]) {
    const current = fixture();
    try {
      const capability = acquireStagingReleaseHostLock({
        ...request(current), ownerPid: process.pid,
      });
      publishStagingReleaseJournal(capability, { ownerPid: process.pid });
      const journaled = markStagingReleaseHostLockJournaled(capability, {
        ownerPid: process.pid,
      });
      const finalized = finalizeStagingReleaseHostLock(journaled, {
        ownerPid: process.pid,
      });
      const killed = spawnSync(process.execPath, [
        '--input-type=module', '-e', CLEAR_PHASE_WORKER,
        MODULE_URL, JSON.stringify(finalized), phase, String(process.pid),
      ], { encoding: 'utf8' });
      assert.equal(killed.status, null, killed.stderr);
      assert.equal(killed.signal, 'SIGKILL', killed.stderr);
      assert.equal(clearStagingReleaseJournal(finalized, { ownerPid: process.pid }), true);
      releaseStagingReleaseHostLock(finalized, { ownerPid: process.pid });
      assertNoLeaseDebris(current);
    } finally {
      fs.rmSync(current.root, { force: true, recursive: true });
    }
  }
});

test('Linux new owner recovers a dead owner journal hardlink publication', {
  skip: !LINUX,
}, () => {
  for (const phase of [
    'after-journal-final-link',
    'after-journal-final-directory-fsync',
  ]) {
    const current = fixture();
    const specification = request(current);
    try {
      const killed = spawnSync(process.execPath, [
        '--input-type=module', '-e', ACQUIRE_PUBLISH_DEATH_WORKER,
        MODULE_URL, JSON.stringify(specification), phase,
      ], { encoding: 'utf8' });
      assert.equal(killed.status, null, killed.stderr);
      assert.equal(killed.signal, 'SIGKILL', killed.stderr);
      const recovered = recoverStagingReleaseHostLock({
        ...specification,
        ownerPid: process.pid,
      });
      assert.equal(recovered.phase, 'PRE_JOURNAL');
      publishStagingReleaseJournal(recovered, { ownerPid: process.pid });
      const journaled = markStagingReleaseHostLockJournaled(recovered, {
        ownerPid: process.pid,
      });
      const finalized = finalizeStagingReleaseHostLock(journaled, {
        ownerPid: process.pid,
      });
      clearStagingReleaseJournal(finalized, { ownerPid: process.pid });
      releaseStagingReleaseHostLock(finalized, { ownerPid: process.pid });
      assertNoLeaseDebris(current);
    } finally {
      fs.rmSync(current.root, { force: true, recursive: true });
    }
  }
});

test('Linux publish-journal CLI requires the exact long-lived owner', {
  skip: !LINUX,
}, () => {
  const current = fixture();
  try {
    const capability = acquireStagingReleaseHostLock({
      ...request(current), ownerPid: process.pid,
    });
    const denied = spawnSync(process.execPath, [
      '--input-type=module', '-e', NONOWNER_PUBLISH_WRAPPER,
      MODULE, JSON.stringify(capability),
    ], { encoding: 'utf8' });
    assert.equal(denied.status, 70, denied.stderr);
    assert.equal(fs.existsSync(stagingReleaseJournalCandidatePath(capability)), false);
    assert.equal(fs.existsSync(capability.binding.journalPath), false);

    const allowed = spawnSync(process.execPath, [
      MODULE, 'publish-journal', String(process.pid), JSON.stringify(capability),
      'IN_PROGRESS',
    ], { encoding: 'utf8' });
    assert.equal(allowed.status, 0, allowed.stderr);
    assert.equal(JSON.parse(allowed.stdout).state, 'IN_PROGRESS');
    const journaled = markStagingReleaseHostLockJournaled(capability, {
      ownerPid: process.pid,
    });
    const finalized = finalizeStagingReleaseHostLock(journaled, {
      ownerPid: process.pid,
    });
    const cleared = spawnSync(process.execPath, [
      MODULE, 'clear-journal', String(process.pid), JSON.stringify(finalized),
    ], { encoding: 'utf8' });
    assert.equal(cleared.status, 0, cleared.stderr);
    assert.equal(cleared.stdout, 'cleared\n');
    releaseStagingReleaseHostLock(finalized, { ownerPid: process.pid });
    assertNoLeaseDebris(current);
  } finally {
    fs.rmSync(current.root, { force: true, recursive: true });
  }
});
