import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import {
  stagingQuiescentMaintenanceEnvironmentValue,
  stagingQuiescentMaintenanceLockBytes,
} from '../scripts/staging-quiescent-maintenance.js';
import { acquireStagingCutoverHostLock } from '../scripts/staging-cutover-host-lock.js';

const SHA = (character) => character.repeat(64);
const LOCKED_NODE = [
  'import fcntl, os, sys',
  'fd = os.open(sys.argv[1], os.O_RDWR)',
  'os.dup2(fd, 8, inheritable=True)',
  'if fd != 8: os.close(fd)',
  'fcntl.flock(8, fcntl.LOCK_EX | fcntl.LOCK_NB)',
  'os.execv(sys.argv[2], sys.argv[2:])',
].join('\n');

function snapshot(directory) {
  const entries = [];
  const visit = (entry) => {
    const stat = fs.lstatSync(entry, { bigint: true });
    assert.ok(stat.isDirectory() || stat.isFile());
    entries.push({ path: path.relative(directory, entry),
      identity: ['dev', 'ino', 'mode', 'uid', 'gid', 'nlink', 'size', 'mtimeNs', 'ctimeNs']
        .map((key) => String(stat[key])),
      sha256: stat.isFile() ? createHash('sha256').update(fs.readFileSync(entry)).digest('hex') : null });
    if (stat.isDirectory()) for (const name of fs.readdirSync(entry).sort()) visit(path.join(entry, name));
  };
  visit(directory);
  return entries;
}

function fixture({ historical = false } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'easyboost-cutover-recovery-'));
  const installRoot = path.join(root, 'helpers');
  const generation = path.join(installRoot, 'generations', SHA('a'));
  const controllerGeneration = historical
    ? path.join(installRoot, 'generations', SHA('b')) : generation;
  const appDirectory = path.join(root, 'app');
  const lockDirectory = path.join(root, 'host-operation.lock');
  fs.mkdirSync(generation, { recursive: true, mode: 0o700 });
  fs.mkdirSync(controllerGeneration, { recursive: true, mode: 0o700 });
  fs.mkdirSync(appDirectory, { mode: 0o700 });
  for (const name of ['posix-session-supervisor.js', 'staging-command-supervisor.js',
    'staging-deadline-control.js', 'staging-quiescent-maintenance.js',
    'staging-transaction-supervisor.js', 'staging-cutover-host-lock.js',
    'staging-runtime-authority.js', 'staging-release-archive.js']) {
    for (const directory of new Set([generation, controllerGeneration])) {
      fs.copyFileSync(path.resolve('scripts', name), path.join(directory, name));
    }
  }
  fs.writeFileSync(path.join(generation, 'package.json'), '{"type":"module"}\n');
  fs.writeFileSync(path.join(controllerGeneration, 'package.json'), '{"type":"module"}\n');
  const lock = path.join(installRoot, 'maintenance.lock');
  const lockBytes = stagingQuiescentMaintenanceLockBytes(installRoot);
  fs.writeFileSync(lock, lockBytes, { mode: 0o600 });
  const args = [path.join(root, 'bridge.tar.gz'), SHA('1'), SHA('2'), SHA('3'),
    '700', '644', '664', 'immutable-archive-v4', SHA('a')];
  const binding = { appDirectory, bridgeSha256: args[1], bundleSha256: args[8],
    legacyAppMode: args[4], legacyAuthoritySha256: SHA('4'),
    legacyComposeMode: args[6], legacyComposeSha256: args[3],
    legacyMarkerMode: args[5], legacyMarkerSha256: args[2], lockDirectory };
  const nonce = createHash('sha256').update(['easyboost-staging-cutover-v1',
    args[1], args[2], args[3], args[4], args[5], args[6], binding.legacyAuthoritySha256,
    args[8]].join('\0')).digest('hex');
  const journal = ['protocol=easyboost-staging-cutover-v1', `bridgeSha256=${args[1]}`,
    `legacyMarkerSha256=${args[2]}`, `legacyComposeSha256=${args[3]}`,
    'legacyAppMode=700', 'legacyMarkerMode=644', 'legacyComposeMode=664',
    `legacyAuthoritySha256=${binding.legacyAuthoritySha256}`, `bundleSha256=${args[8]}`,
    `nonce=${nonce}`, ''].join('\n');
  fs.writeFileSync(path.join(generation, 'acquire.mjs'), [
    "import fs from 'node:fs';",
    "import { acquireStagingCutoverHostLock } from './staging-cutover-host-lock.js';",
    `if (!fs.existsSync(${JSON.stringify(path.join(appDirectory, '.staging-recovery-required'))})) fs.writeFileSync(${JSON.stringify(path.join(appDirectory, '.staging-recovery-required'))},`,
    `  ${JSON.stringify(journal)}, { mode: 0o600 });`,
    `const capability = acquireStagingCutoverHostLock({ ...${JSON.stringify(binding)},`,
    `  nonce: ${JSON.stringify(nonce)}, ownerPid: Number(process.argv[2]) });`,
    `fs.writeFileSync(${JSON.stringify(path.join(root, 'capability.json'))}, JSON.stringify(capability), { mode: 0o600 });`,
  ].join('\n'));
  fs.writeFileSync(path.join(generation, 'staging-cutover.sh'), [
    '#!/bin/bash', 'set -euo pipefail', 'script_dir="${BASH_SOURCE[0]%/*}"',
    'node "$script_dir/staging-transaction-supervisor.js" --ready 60 5000',
    'node "$script_dir/staging-command-supervisor.js" 5 "$$" -- node -e "process.exit(0)"',
    'node "$script_dir/acquire.mjs" "$$"',
    'if [ -f "$TMPDIR/resume" ]; then',
    '  node "$script_dir/staging-transaction-supervisor.js" --request DISARM 0 1 5000',
    '  exit 0',
    'fi',
    'exit 1',
  ].join('\n'));
  fs.writeFileSync(path.join(controllerGeneration, 'entry.mjs'), [
    "import { runStagingTransaction, recoverStagingTransaction } from './staging-transaction-supervisor.js';",
    'const options = {',
    `  script: process.env.TEST_SCRIPT ?? ${JSON.stringify(path.join(generation, 'staging-cutover.sh'))},`,
    `  args: ${JSON.stringify(args)}, transactionSeconds: 60, recoverySeconds: 60 };`,
    'if (process.env.TEST_ARCHIVE) options.args[0] = process.env.TEST_ARCHIVE;',
    "if (process.argv[2] === 'recover') {",
    '  try { recoverStagingTransaction({ ...options, recoveryAuthority: JSON.parse(process.argv[3]) }); }',
    '  catch (error) {',
    '    const messages = []; for (let cause = error; cause; cause = cause.cause) messages.push(cause.message);',
    '    console.log(JSON.stringify({ messages, authority: error.recoveryAuthority }));',
    '    process.exitCode = error.exitCode ?? 70;',
    '  }',
    '} else {',
    '  process.exitCode = await runStagingTransaction({ ...options,',
    '    reportRecoveryRequired(authority) { console.log(JSON.stringify(authority)); },',
    '  });',
    '}',
  ].join('\n'));
  const deadlineControlRoot = path.join(root, 'easyboost-staging-deadline-controls');
  const sessionControlRoot = path.join(root, 'easyboost-posix-session-controls');
  const continuationFile = path.join(root, 'continuation.json');
  fs.writeFileSync(path.join(controllerGeneration, 'capsule.mjs'), [
    "import fs from 'node:fs';",
    "import { runStagingTransaction, recoverStagingTransaction } from './staging-transaction-supervisor.js';",
    `import { createPinnedMaintenanceAdapter } from ${JSON.stringify(new URL('../.scratch/staging-v4-cutover/debug/issue54-maintenance-adapter.mjs', import.meta.url).href)};`,
    'try {',
    '  const prepareMaintenance = await createPinnedMaintenanceAdapter({',
    `    installRoot: ${JSON.stringify(installRoot)}, helperDirectory: ${JSON.stringify(controllerGeneration)},`,
    `    deadlineControlRoot: ${JSON.stringify(deadlineControlRoot)}, sessionControlRoot: ${JSON.stringify(sessionControlRoot)},`,
    `    continuationProfile: JSON.parse(fs.readFileSync(${JSON.stringify(continuationFile)}, 'utf8')),`,
    '  });',
    `  const options = { script: ${JSON.stringify(path.join(generation, 'staging-cutover.sh'))},`,
    `    args: ${JSON.stringify(args)}, transactionSeconds: 60, recoverySeconds: 60, prepareMaintenance,`,
    `    deadlineControlRoot: process.env.TEST_DEADLINE_ROOT ?? ${JSON.stringify(deadlineControlRoot)},`,
    `    sessionControlRoot: process.env.TEST_SESSION_ROOT ?? ${JSON.stringify(sessionControlRoot)} };`,
    '  if (process.env.TEST_ARCHIVE) options.args[0] = process.env.TEST_ARCHIVE;',
    "  if (process.argv[2] !== 'capsule-run') recoverStagingTransaction({ ...options,",
    '    ...(process.argv[3] === undefined ? {} : { recoveryAuthority: JSON.parse(process.argv[3]) }) });',
    "  if (process.argv[2] !== 'capsule-recover') process.exitCode = await runStagingTransaction(options);",
    '} catch (error) {',
    '  const messages = []; for (let cause = error; cause; cause = cause.cause) messages.push(cause.message);',
    '  console.log(JSON.stringify({ messages, authority: error.recoveryAuthority }));',
    '  process.exitCode = error.exitCode ?? 125;',
    '}',
  ].join('\n'));
  const environment = { PATH: process.env.PATH, TMPDIR: root, STAGING_APP_DIR: appDirectory,
    EASYBOOST_HOST_OPERATION_LOCK_DIR: lockDirectory,
    EASYBOOST_STAGING_QUIESCENT_MAINTENANCE: stagingQuiescentMaintenanceEnvironmentValue(lockBytes) };
  return { root, appDirectory, lockDirectory, generation, deadlineControlRoot, sessionControlRoot,
    binding: { ...binding, nonce },
    pinContinuation() {
      const identity = (directory) => {
        const stat = fs.lstatSync(directory, { bigint: true });
        return Object.fromEntries(['dev', 'ino', 'birthtimeNs', 'uid', 'gid', 'mode']
          .map((key) => [key, String(stat[key])]));
      };
      fs.writeFileSync(continuationFile, JSON.stringify({
        script: path.join(generation, 'staging-cutover.sh'), args, appDirectory, lockDirectory,
        rootIdentities: { deadline: identity(deadlineControlRoot), session: identity(sessionControlRoot) },
      }), { mode: 0o600, flag: 'wx' });
    },
    run(action = 'run', authority, extraEnvironment = {}) {
      return spawnSync('/usr/bin/python3', ['-I', '-S', '-c', LOCKED_NODE, lock,
        process.execPath, path.join(controllerGeneration, action.startsWith('capsule') ? 'capsule.mjs' : 'entry.mjs'), action,
        ...(authority === undefined ? [] : [JSON.stringify(authority)])],
      { env: { ...environment, ...extraEnvironment }, encoding: 'utf8', timeout: 30_000 });
    },
  };
}

test('installed recovery retires the interrupted cutover controls while preserving its dead typed guard and journal', {
  skip: process.platform !== 'linux',
}, () => {
  const f = fixture({ historical: true });
  let settled = false;
  try {
    const failed = f.run();
    assert.equal(failed.error, undefined);
    assert.equal(failed.status, 125, failed.stderr);
    const authority = JSON.parse(failed.stdout.trim());
    const owner = JSON.parse(fs.readFileSync(path.join(f.lockDirectory, 'owner.json'), 'utf8')).owner;
    assert.equal(fs.existsSync(`/proc/${owner.pid}`), false);
    assert.equal(fs.readFileSync(path.join(authority.posixSessionControlDirectory,
      'staging-host-guard.json')).length, 0);
    const guard = snapshot(f.lockDirectory);
    const app = snapshot(f.appDirectory);
    const recovered = f.run('recover', authority);
    assert.equal(recovered.error, undefined);
    assert.equal(recovered.status, 0, `${recovered.stdout}\n${recovered.stderr}`);
    assert.equal(fs.existsSync(authority.posixSessionControlDirectory), false);
    assert.equal(fs.existsSync(authority.deadlineControlDirectory), false);
    assert.deepEqual(snapshot(f.lockDirectory), guard);
    assert.deepEqual(snapshot(f.appDirectory), app);
    settled = true;
  } finally {
    // Failed genuine controls stay inside this fixture for diagnosis. The
    // isolated test environment owns their eventual disposal.
    if (settled) fs.rmSync(f.root, { recursive: true, force: true });
  }
});

const refusalCases = [
  ['a live typed owner', (f) => { acquireStagingCutoverHostLock(f.binding); }],
  ['a foreign transition', (f) => {
    const file = path.join(f.lockDirectory, 'owner.json');
    const owner = JSON.parse(fs.readFileSync(file, 'utf8'));
    owner.binding.bridgeSha256 = SHA('f');
    fs.writeFileSync(file, `${JSON.stringify(owner)}\n`);
  }],
  ['an unknown typed protocol', (f) => {
    const file = path.join(f.lockDirectory, 'owner.json');
    const owner = JSON.parse(fs.readFileSync(file, 'utf8'));
    owner.protocol = 'foreign-owner-v1';
    fs.writeFileSync(file, `${JSON.stringify(owner)}\n`);
  }],
  ['a nonmatching journal', (f) => {
    const file = path.join(f.appDirectory, '.staging-recovery-required');
    fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace(`nonce=${f.binding.nonce}`, `nonce=${SHA('f')}`));
  }],
  ['a missing journal', (f) => {
    fs.renameSync(path.join(f.appDirectory, '.staging-recovery-required'),
      path.join(f.appDirectory, 'saved-journal'));
  }],
  ['mixed generic and typed guard records', (f) => {
    fs.writeFileSync(path.join(f.lockDirectory, 'owner'), 'foreign generic owner\n', { mode: 0o600 });
  }],
  ['a multiply linked initial owner record', (f) => {
    fs.linkSync(path.join(f.lockDirectory, 'owner.json'), path.join(f.appDirectory, 'owner-link'));
  }],
  ['an ambiguous session guard association', (f, authority) => {
    fs.writeFileSync(path.join(authority.posixSessionControlDirectory, 'staging-host-guard.json'),
      'staging host guard acquisition pending\n');
  }],
  ['an unfinished real typed adoption publication', (f) => {
    const child = spawnSync(process.execPath, ['--input-type=module', '-e', [
      `import { acquireStagingCutoverHostLock } from ${JSON.stringify(new URL('../scripts/staging-cutover-host-lock.js', import.meta.url).href)};`,
      `acquireStagingCutoverHostLock({ ...${JSON.stringify(f.binding)},`,
      "afterPhase(phase) { if (phase === 'after-adoption-linked') process.exit(1); } });",
    ].join('\n')], { encoding: 'utf8', timeout: 5000 });
    assert.equal(child.error, undefined);
    assert.equal(child.status, 1, child.stderr);
  }],
];

for (const [label, change] of refusalCases) {
  test(`installed cutover recovery refuses ${label} and retains its guards and controls`, {
    skip: process.platform !== 'linux',
  }, () => {
    const f = fixture();
    const failed = f.run();
    assert.equal(failed.error, undefined);
    assert.equal(failed.status, 125, failed.stderr);
    const authority = JSON.parse(failed.stdout.trim());
    change(f, authority);
    const guard = snapshot(f.lockDirectory);
    const app = snapshot(f.appDirectory);
    const candidates = fs.readdirSync(f.root).filter((name) => name.startsWith('host-operation.lock.'))
      .map((name) => [name, snapshot(path.join(f.root, name))]);
    const recovered = f.run('recover', authority);
    assert.equal(recovered.error, undefined);
    assert.equal(recovered.status, 125, `${recovered.stdout}\n${recovered.stderr}`);
    assert.ok(JSON.parse(recovered.stdout.trim()).authority);
    assert.equal(fs.existsSync(authority.posixSessionControlDirectory), true);
    assert.equal(fs.existsSync(authority.deadlineControlDirectory), true);
    assert.deepEqual(snapshot(f.lockDirectory), guard);
    assert.deepEqual(snapshot(f.appDirectory), app);
    for (const [name, entries] of candidates) assert.deepEqual(snapshot(path.join(f.root, name)), entries);
    // All fixture producers exited and recovery never signals. The remaining
    // durable controls are private, known test data, not an active transaction.
    fs.rmSync(f.root, { recursive: true, force: true });
  });
}

test('installed cutover resume rejects the same script name outside the verified helper root', {
  skip: process.platform !== 'linux',
}, () => {
  const f = fixture();
  const failed = f.run();
  assert.equal(failed.status, 125, failed.stderr);
  const authority = JSON.parse(failed.stdout.trim());
  const recovered = f.run('recover', authority);
  assert.equal(recovered.status, 0, `${recovered.stdout}\n${recovered.stderr}`);
  const guard = snapshot(f.lockDirectory);
  const app = snapshot(f.appDirectory);
  const resumed = f.run('run', undefined, {
    TEST_SCRIPT: path.join(f.root, 'foreign-helpers', 'generations', SHA('a'), 'staging-cutover.sh'),
  });
  assert.equal(resumed.error, undefined);
  assert.equal(resumed.status, 75, `${resumed.stdout}\n${resumed.stderr}`);
  assert.deepEqual(snapshot(f.lockDirectory), guard);
  assert.deepEqual(snapshot(f.appDirectory), app);
  fs.rmSync(f.root, { recursive: true, force: true });
});

test('a different archive path cannot bypass recovery of the original retained cutover controls', {
  skip: process.platform !== 'linux',
}, () => {
  const f = fixture();
  const failed = f.run();
  assert.equal(failed.status, 125, failed.stderr);
  const authority = JSON.parse(failed.stdout.trim());
  const guard = snapshot(f.lockDirectory);
  const app = snapshot(f.appDirectory);
  const session = snapshot(authority.posixSessionControlDirectory);
  const deadline = snapshot(authority.deadlineControlDirectory);
  fs.writeFileSync(path.join(f.root, 'resume'), 'resume\n', { mode: 0o600 });
  const resumed = f.run('run', undefined, { TEST_ARCHIVE: path.join(f.root, 'another-bridge.tar.gz') });
  assert.equal(resumed.error, undefined);
  assert.equal(resumed.status, 75, `${resumed.stdout}\n${resumed.stderr}`);
  assert.deepEqual(snapshot(f.lockDirectory), guard);
  assert.deepEqual(snapshot(f.appDirectory), app);
  assert.deepEqual(snapshot(authority.posixSessionControlDirectory), session);
  assert.deepEqual(snapshot(authority.deadlineControlDirectory), deadline);
  fs.rmSync(f.root, { recursive: true, force: true });
});

test('a verified capsule retries in a new process after recovery and adopts the original historical cutover guard', {
  skip: process.platform !== 'linux',
}, () => {
  const f = fixture({ historical: true });
  let settled = false;
  try {
    const failed = f.run();
    assert.equal(failed.error, undefined);
    assert.equal(failed.status, 125, failed.stderr);
    const authority = JSON.parse(failed.stdout.trim());
    f.pinContinuation();
    const recovered = f.run('capsule-recover', authority);
    assert.equal(recovered.status, 0, `${recovered.stdout}\n${recovered.stderr}`);
    const original = fs.readFileSync(path.join(f.lockDirectory, 'owner.json'));
    fs.writeFileSync(path.join(f.root, 'resume'), 'resume\n', { mode: 0o600 });
    const resumed = f.run('capsule-recover-run');
    assert.equal(resumed.error, undefined);
    assert.equal(resumed.status, 0, `${resumed.stdout}\n${resumed.stderr}`);
    const capability = JSON.parse(fs.readFileSync(path.join(f.root, 'capability.json'), 'utf8'));
    assert.match(path.basename(capability.claimPath), /^claim-[a-f0-9]{64}\.json$/u);
    assert.equal(fs.readdirSync(f.lockDirectory).length, 2);
    assert.deepEqual(fs.readFileSync(path.join(f.lockDirectory, 'owner.json')), original);
    assert.equal(fs.existsSync(authority.posixSessionControlDirectory), false);
    assert.equal(fs.existsSync(authority.deadlineControlDirectory), false);
    settled = true;
  } finally {
    if (settled) fs.rmSync(f.root, { recursive: true, force: true });
  }
});

test('a verified capsule recovers the actual original controls and resumes the cutover in one process', {
  skip: process.platform !== 'linux',
}, () => {
  const f = fixture({ historical: true });
  const failed = f.run();
  assert.equal(failed.status, 125, failed.stderr);
  const authority = JSON.parse(failed.stdout.trim());
  f.pinContinuation();
  fs.writeFileSync(path.join(f.root, 'resume'), 'resume\n', { mode: 0o600 });
  const resumed = f.run('capsule-recover-run', authority);
  assert.equal(resumed.error, undefined);
  assert.equal(resumed.status, 0, `${resumed.stdout}\n${resumed.stderr}`);
  assert.equal(fs.readdirSync(f.lockDirectory).length, 2);
  assert.equal(fs.existsSync(authority.posixSessionControlDirectory), false);
  assert.equal(fs.existsSync(authority.deadlineControlDirectory), false);
  fs.rmSync(f.root, { recursive: true, force: true });
});

test('the actual capsule cannot authorize continuation while the original controls remain', {
  skip: process.platform !== 'linux',
}, () => {
  const f = fixture();
  const failed = f.run();
  assert.equal(failed.status, 125, failed.stderr);
  const authority = JSON.parse(failed.stdout.trim());
  f.pinContinuation();
  const guard = snapshot(f.lockDirectory);
  const session = snapshot(authority.posixSessionControlDirectory);
  const deadline = snapshot(authority.deadlineControlDirectory);
  const resumed = f.run('capsule-run');
  assert.equal(resumed.status, 75, `${resumed.stdout}\n${resumed.stderr}`);
  assert.match(resumed.stderr, /original cutover control allocation still requires recovery/u);
  assert.deepEqual(snapshot(f.lockDirectory), guard);
  assert.deepEqual(snapshot(authority.posixSessionControlDirectory), session);
  assert.deepEqual(snapshot(authority.deadlineControlDirectory), deadline);
  fs.rmSync(f.root, { recursive: true, force: true });
});

for (const change of ['archive', 'root-path', 'root-allocation', 'unprofiled-run']) {
  test(`completed recovery cannot authorize a ${change} change to the pinned continuation`, {
    skip: process.platform !== 'linux',
  }, () => {
    const f = fixture();
    const failed = f.run();
    assert.equal(failed.status, 125, failed.stderr);
    f.pinContinuation();
    const recovered = f.run('capsule-recover', JSON.parse(failed.stdout.trim()));
    assert.equal(recovered.status, 0, `${recovered.stdout}\n${recovered.stderr}`);
    const guard = snapshot(f.lockDirectory);
    const app = snapshot(f.appDirectory);
    fs.writeFileSync(path.join(f.root, 'resume'), 'resume\n', { mode: 0o600 });
    const environment = {};
    if (change === 'archive') environment.TEST_ARCHIVE = path.join(f.root, 'alternate-archive.tar.gz');
    if (change === 'root-path') {
      environment.TEST_SESSION_ROOT = path.join(f.root, 'alternate-empty-sessions');
      fs.mkdirSync(environment.TEST_SESSION_ROOT, { mode: 0o700 });
    }
    if (change === 'root-allocation') {
      fs.renameSync(f.sessionControlRoot, `${f.sessionControlRoot}.original`);
      fs.mkdirSync(f.sessionControlRoot, { mode: 0o700 });
    }
    const resumed = f.run(change === 'unprofiled-run' ? 'run' : 'capsule-run', undefined, environment);
    assert.equal(resumed.error, undefined);
    assert.equal(resumed.status, change === 'root-path' || change === 'root-allocation' ? 125 : 75,
      `${resumed.stdout}\n${resumed.stderr}`);
    assert.deepEqual(snapshot(f.lockDirectory), guard);
    assert.deepEqual(snapshot(f.appDirectory), app);
    fs.rmSync(f.root, { recursive: true, force: true });
  });
}
