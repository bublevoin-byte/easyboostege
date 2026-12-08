import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import {
  stagingQuiescentMaintenanceEnvironmentValue,
  stagingQuiescentMaintenanceLockBytes,
} from '../scripts/staging-quiescent-maintenance.js';
import { inspectPosixSession } from '../scripts/posix-session-supervisor.js';

const lockedNode = [
  'import fcntl, os, sys',
  'fd = os.open(sys.argv[1], os.O_RDWR)',
  'os.dup2(fd, 8, inheritable=True)',
  'if fd != 8: os.close(fd)',
  'fcntl.flock(8, fcntl.LOCK_EX | fcntl.LOCK_NB)',
  'fd = os.open(sys.argv[2], os.O_RDONLY)',
  'os.dup2(fd, 9, inheritable=True)',
  'if fd != 9: os.close(fd)',
  'os.environ["EASYBOOST_STAGING_NODE_AUTHORITY"] = "easyboost-staging-node-authority-v1:9:" + str(os.getpid()) + ":" + os.environ["TEST_NODE_DIGEST"]',
  'os.execv(sys.argv[2], sys.argv[2:])',
].join('\n');

function fixture({ interruptBinding = false, replaceGuardAtBind = false,
  interruptAcquire = false } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'easyboost-host-guard-'));
  const installRoot = path.join(root, 'helpers');
  const generation = path.join(installRoot, 'generations', 'a'.repeat(64));
  const app = path.join(root, 'app');
  const nodeDirectory = path.join(root, 'node-authority');
  const nodeExecutable = path.join(nodeDirectory, 'node');
  fs.mkdirSync(generation, { recursive: true, mode: 0o700 });
  fs.mkdirSync(app, { mode: 0o700 });
  // The installed launcher uses its own private runtime allocation, not the
  // runner/toolcache executable whose owner or writable mode may differ.
  fs.mkdirSync(nodeDirectory, { mode: 0o700 });
  fs.copyFileSync(process.execPath, nodeExecutable, fs.constants.COPYFILE_EXCL);
  fs.chmodSync(nodeExecutable, 0o755);
  const nodeIdentity = fs.lstatSync(nodeExecutable);
  const sourceNodeIdentity = fs.statSync(process.execPath);
  assert.ok(nodeIdentity.isFile() && !nodeIdentity.isSymbolicLink());
  assert.equal(nodeIdentity.nlink, 1);
  assert.equal(nodeIdentity.uid, process.getuid());
  assert.equal(nodeIdentity.mode & 0o7777, 0o755);
  assert.notEqual(`${nodeIdentity.dev}:${nodeIdentity.ino}`,
    `${sourceNodeIdentity.dev}:${sourceNodeIdentity.ino}`);
  const nodeDigest = createHash('sha256').update(fs.readFileSync(nodeExecutable)).digest('hex');
  assert.equal(nodeDigest, createHash('sha256').update(fs.readFileSync(process.execPath)).digest('hex'));
  for (const name of ['posix-session-supervisor.js', 'staging-command-supervisor.js',
    'staging-deadline-control.js', 'staging-quiescent-maintenance.js',
    'staging-transaction-supervisor.js', 'staging-release-common.sh',
    'staging-cutover-host-lock.js', 'staging-runtime-authority.js', 'staging-release-archive.js']) {
    fs.copyFileSync(path.resolve('scripts', name), path.join(generation, name));
  }
  fs.writeFileSync(path.join(generation, 'package.json'), '{"type":"module"}\n');
  const lock = path.join(installRoot, 'maintenance.lock');
  const lockBytes = stagingQuiescentMaintenanceLockBytes(installRoot);
  fs.writeFileSync(lock, lockBytes, { mode: 0o600 });
  const guard = path.join(root, 'host-operation.lock');
  const environment = { ...process.env, TMPDIR: root, STAGING_APP_DIR: app,
    ...(interruptBinding ? { TEST_INTERRUPT_BINDING: '1' } : {}),
    ...(replaceGuardAtBind ? { TEST_REPLACE_GUARD_AT_BIND: '1' } : {}),
    ...(interruptAcquire ? { TEST_INTERRUPT_ACQUIRE: '1' } : {}),
    EASYBOOST_HOST_OPERATION_LOCK_DIR: guard,
    TEST_NODE_DIGEST: nodeDigest,
    EASYBOOST_STAGING_QUIESCENT_MAINTENANCE: stagingQuiescentMaintenanceEnvironmentValue(lockBytes),
  };
  const deploy = fs.readFileSync('scripts/staging-deploy.sh', 'utf8').replace(/\r\n/gu, '\n');
  const cleanup = deploy.slice(deploy.indexOf('cleanup() {\n'),
    deploy.indexOf('  if [ "$primary_status" -ne 0 ] && [ "$authority_violation"'));
  assert.ok(cleanup.startsWith('cleanup() {\n'));
  assert.ok(cleanup.includes('begin_recovery_deadline'));
  const script = [
    '#!/bin/bash', 'set -euo pipefail', 'umask 077',
    'script_dir="${BASH_SOURCE[0]%/*}"', 'source "$script_dir/staging-release-common.sh"',
    'if [ "${TEST_INTERRUPT_BINDING:-}" = 1 ] || [ "${TEST_REPLACE_GUARD_AT_BIND:-}" = 1 ] || [ "${TEST_INTERRUPT_ACQUIRE:-}" = 1 ]; then',
    '  node() { EASYBOOST_STAGING_NODE_COMMAND="$staging_node_executable" EASYBOOST_STAGING_NODE_CHAIN_AUTHORITY="$staging_node_chain_authority" "$staging_node_executable" --import "$script_dir/binding-fault.mjs" "$@"; }',
    'fi',
    'if [ "${TEST_INTERRUPT_ACQUIRE:-}" = 1 ]; then mkdir() { ( command mkdir "$@"; kill -KILL "$BASHPID" ); }; fi',
    'TRANSACTION_SECONDS=60', 'RECOVERY_SECONDS=60',
    'app_dir="$STAGING_APP_DIR"', 'recovery_marker="$app_dir/.staging-recovery-required"',
    "trap 'exit 124' TERM", 'begin_transaction_deadline', 'trap stop_early_deadline EXIT',
    'acquire_host_operation_lock staging-release',
    cleanup, '  settle_deadline_watchdog_and_release_host_lock "$primary_status"',
    '  exit "$primary_status"', '}', 'trap cleanup EXIT',
    '[ ! -e "$recovery_marker" ] || exit 70',
    'printf "%s" "$$" > "$STAGING_APP_DIR/shell-pid"',
    'run_bounded 60 /bin/bash -c \'printf "%s" "$$" > "$STAGING_APP_DIR/ready"; while [ ! -f "$STAGING_APP_DIR/finish" ]; do /usr/bin/sleep 0.02; done\'',
  ].join('\n');
  fs.writeFileSync(path.join(generation, 'first.sh'), script);
  fs.writeFileSync(path.join(generation, 'next.sh'), script);
  const early = ['#!/bin/bash', 'set -euo pipefail',
    'source "${BASH_SOURCE[0]%/*}/staging-release-common.sh"', 'TRANSACTION_SECONDS=60',
    "trap 'exit 124' TERM", 'begin_transaction_deadline', 'trap stop_early_deadline EXIT'];
  fs.writeFileSync(path.join(generation, 'early.sh'), [...early, 'exit "$1"'].join('\n'));
  fs.writeFileSync(path.join(generation, 'contended.sh'), [...early,
    'mkdir -m 700 "$EASYBOOST_HOST_OPERATION_LOCK_DIR"',
    'printf "foreign holder\\n" > "$EASYBOOST_HOST_OPERATION_LOCK_DIR/owner"',
    'acquire_host_operation_lock staging-release'].join('\n'));
  fs.writeFileSync(path.join(generation, 'binding-fault.mjs'), [
    "import fs from 'node:fs';",
    'if (process.argv.includes("--begin-host-guard") && process.env.TEST_INTERRUPT_ACQUIRE === "1") {',
    '  const mkdir = fs.mkdirSync;',
    '  fs.mkdirSync = (entry, ...args) => { mkdir(entry, ...args);',
    '    if (entry === process.env.EASYBOOST_HOST_OPERATION_LOCK_DIR) throw Object.assign(new Error("ambiguous acquisition interruption"), { code: "EIO" }); };',
    '}',
    'if (process.argv.includes("--bind-host-guard") && process.env.TEST_REPLACE_GUARD_AT_BIND === "1") {',
    '  const guard = process.env.EASYBOOST_HOST_OPERATION_LOCK_DIR;',
    '  fs.renameSync(guard, `${guard}.original`); fs.mkdirSync(guard, { mode: 0o700 });',
    '  fs.copyFileSync(`${guard}.original/owner`, `${guard}/owner`);',
    '}',
    'if (process.argv.includes("--bind-host-guard") && process.env.TEST_INTERRUPT_BINDING === "1") {',
    '  const write = fs.writeFileSync;',
    '  fs.writeFileSync = (entry, ...args) => { write(entry, ...args);',
    '    if (typeof entry === "number" && fs.readlinkSync(`/proc/self/fd/${entry}`).endsWith("/staging-host-guard.json")) process.kill(process.pid, "SIGKILL"); };',
    '}',
  ].join('\n'));
  fs.writeFileSync(path.join(generation, 'entry.mjs'), [
    "import { runStagingTransaction, recoverStagingTransaction } from './staging-transaction-supervisor.js';",
    "import fs from 'node:fs';",
    "import { fileURLToPath } from 'node:url';",
    "import childProcess from 'node:child_process';",
    "import { syncBuiltinESMExports } from 'node:module';",
    'if (process.env.TEST_REPLACE_GUARD_AT_CLAIM) {',
    '  const spawn = childProcess.spawnSync; let replaced = false;',
    '  const guard = process.env.EASYBOOST_HOST_OPERATION_LOCK_DIR;',
    '  const replace = () => {',
    '    if (replaced) return; replaced = true;',
    '    fs.renameSync(guard, `${guard}.original`); fs.mkdirSync(guard, { mode: 0o700 });',
    '    if (process.env.TEST_REPLACE_GUARD_AT_CLAIM !== "empty") fs.writeFileSync(`${guard}/foreign`, "foreign allocation must survive\\n", { mode: 0o600 });',
    '    fs.writeFileSync(`${guard}.replacement-inode`, String(fs.statSync(guard).ino));',
    '  };',
    '  const rmdir = fs.rmdirSync;',
    '  fs.rmdirSync = (entry, ...args) => { if (entry === guard) replace(); return rmdir(entry, ...args); };',
    '  childProcess.spawnSync = (command, args, ...options) => {',
    '    if (!replaced && command === "/usr/bin/python3" && args.at(-2) === guard && args.at(-1).endsWith("/payload")) {',
    '      replace();',
    '    } return spawn(command, args, ...options);',
    '  }; syncBuiltinESMExports();',
    '}',
    'if (process.env.TEST_INTERRUPT_RETIREMENT === "1") {',
    '  const unlink = fs.unlinkSync;',
    '  fs.unlinkSync = (entry) => { unlink(entry);',
    '    if (typeof entry === "string" && entry.startsWith("/proc/") && entry.endsWith("/owner")) process.kill(process.pid, "SIGKILL"); };',
    '}',
    'if (process.env.TEST_REPLACE_APP_AT_MARKER === "1") {',
    '  const open = fs.openSync; let replaced = false;',
    '  fs.openSync = (entry, flags, ...args) => {',
    '    if (!replaced && typeof entry === "string" && entry.endsWith("/.staging-recovery-required") && (flags & fs.constants.O_CREAT)) {',
    '      replaced = true; const app = process.env.STAGING_APP_DIR;',
    '      fs.renameSync(app, `${app}.original`); fs.mkdirSync(app, { mode: 0o700 });',
    '      fs.writeFileSync(`${app}/application-data`, "replacement must survive\\n");',
    '    } return open(entry, flags, ...args);',
    '  };',
    '}',
    'const recovering = process.argv[2] === "recover";',
    'const options = {',
    "script: fileURLToPath(new URL(recovering ? 'first.sh' : process.argv[2], import.meta.url)),",
    'args: process.argv.slice(3), transactionSeconds: 60, recoverySeconds: 60 };',
    'if (recovering) recoverStagingTransaction(options);',
    'else process.exitCode = await runStagingTransaction(options);',
  ].join('\n'));
  const command = (name, args) => ['-I', '-S', '-c', lockedNode, lock,
    nodeExecutable, path.join(generation, 'entry.mjs'), name, ...args];
  return { root, app, guard, generation, environment,
    launch(name = 'first.sh', args = []) {
      const child = spawn('/usr/bin/python3', command(name, args), {
        env: environment, stdio: ['ignore', 'pipe', 'pipe'],
      });
      const result = { child, exit: null, stderr: '' };
      child.stderr.on('data', (bytes) => { result.stderr = `${result.stderr}${bytes}`.slice(-16_384); });
      child.on('error', (error) => { result.exit = { error }; });
      child.on('exit', (status, signal) => { result.exit = { status, signal }; });
      return result;
    },
    run(name = 'next.sh', args = [], extraEnvironment = {}) {
      return spawnSync('/usr/bin/python3', command(name, args), {
        env: { ...environment, ...extraEnvironment }, encoding: 'utf8', timeout: 10_000,
      });
    },
  };
}

async function waitFor(predicate, label) {
  const deadline = performance.now() + 15_000;
  while (performance.now() < deadline) {
    if (predicate()) return;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  assert.fail(typeof label === 'function' ? label() : label);
}

function processIdentity(pid) {
  try {
    const bytes = fs.readFileSync(`/proc/${pid}/stat`, 'utf8');
    const fields = bytes.slice(bytes.lastIndexOf(')') + 2).trim().split(/\s+/u);
    return { pid, parentPid: Number(fields[1]), processGroupId: Number(fields[2]),
      sessionId: Number(fields[3]), startTime: fields[19] };
  } catch (error) {
    if (error.code === 'ENOENT' || error.code === 'ESRCH') return null;
    throw error;
  }
}

function diagnostic(value) {
  return value.replace(/STAGING_TRANSACTION_RECOVERY_REQUIRED[^\n]*/gu,
    'STAGING_TRANSACTION_RECOVERY_REQUIRED [retained private authority]');
}

test('an installed entry recovers the exact killed transaction guard across operations and preserves the marker and app', {
  skip: process.platform !== 'linux',
}, async () => {
  const f = fixture();
  const first = f.launch('first.sh', ['old-invocation']);
  let leaf; let outer; let leafWrapper; let succeeded = false;
  try {
    await waitFor(() => fs.existsSync(path.join(f.app, 'ready')),
      () => `transaction did not reach barrier: ${JSON.stringify(first.exit)} ${diagnostic(first.stderr)}`);
    leaf = processIdentity(Number(fs.readFileSync(path.join(f.app, 'ready'), 'utf8')));
    leafWrapper = processIdentity(leaf.parentPid);
    const shell = processIdentity(Number(fs.readFileSync(path.join(f.app, 'shell-pid'), 'utf8')));
    outer = processIdentity(shell.parentPid);
    const active = spawnSync('/bin/bash', ['-c',
      'source "$1/staging-release-common.sh"; acquire_host_operation_lock staging-release',
      'contender', f.generation], { env: f.environment, encoding: 'utf8', timeout: 3000 });
    assert.equal(active.status, 75, active.stderr);
    const marker = Buffer.from('manual recovery required\noriginal-journal=retained\n');
    fs.writeFileSync(path.join(f.app, '.staging-recovery-required'), marker, { mode: 0o600 });
    fs.writeFileSync(path.join(f.app, 'application-data'), 'must survive\n');
    first.child.kill('SIGKILL');
    await waitFor(() => first.exit, 'original controller must exit');
    assert.equal(first.exit.signal, 'SIGKILL');
    await waitFor(() => processIdentity(leaf.pid)?.startTime !== leaf.startTime,
      'original leaf must exit before the unchanged five-second contender loop');
    const until = performance.now() + 5000;
    let next;
    do {
      next = f.run('next.sh', ['different-invocation']);
      if (next.status !== 75) break;
      await new Promise((resolve) => setTimeout(resolve, 50));
    } while (performance.now() < until);
    assert.equal(next.status, 70, diagnostic(`${next.stderr}\noriginal: ${first.stderr}`));
    assert.equal(fs.existsSync(f.guard), false);
    assert.deepEqual(fs.readFileSync(path.join(f.app, '.staging-recovery-required')), marker);
    assert.equal(fs.readFileSync(path.join(f.app, 'application-data'), 'utf8'), 'must survive\n');
    succeeded = true;
  } finally {
    if (!first.exit) first.child.kill('SIGKILL');
    // Retain unsuccessful fixtures and their original recovery authorities.
    if (succeeded) {
      await waitFor(() => first.exit && [outer, leafWrapper].every((identity) =>
        inspectPosixSession(identity).state === 'absent'), 'original owned groups must settle');
      fs.rmSync(f.root, { recursive: true, force: true });
    }
  }
});

test('an ambiguous host guard acquisition failure retains its owning authority', {
  skip: process.platform !== 'linux',
}, () => {
  const f = fixture({ interruptAcquire: true });
  const first = f.run('first.sh');
  assert.equal(first.status, 125, diagnostic(first.stderr));
  assert.match(first.stderr, /STAGING_TRANSACTION_RECOVERY_REQUIRED/u);
  assert.equal(fs.existsSync(f.guard), true);
  assert.equal(fs.existsSync(path.join(f.app, 'ready')), false);
  assert.equal(fs.existsSync(path.join(f.app, '.staging-recovery-required')), false);
  assert.equal(f.run().status, 75);
});

test('a normally completed bound host guard releases for the next transaction', {
  skip: process.platform !== 'linux',
}, () => {
  const f = fixture();
  fs.writeFileSync(path.join(f.app, 'finish'), 'finish\n');
  for (const operation of ['first.sh', 'next.sh']) {
    const result = f.run(operation);
    assert.equal(result.status, 0, diagnostic(result.stderr));
    assert.equal(fs.existsSync(f.guard), false);
    assert.equal(fs.existsSync(path.join(f.app, '.staging-recovery-required')), false);
  }
  fs.rmSync(f.root, { recursive: true, force: true });
});

test('a READY then DISARM entry preserves early exit statuses without acquiring a guard', {
  skip: process.platform !== 'linux',
}, () => {
  const f = fixture();
  for (const status of [64, 69, 75]) {
    const result = f.run('early.sh', [String(status)]);
    assert.equal(result.status, status, diagnostic(result.stderr));
    assert.doesNotMatch(result.stderr, /STAGING_TRANSACTION_RECOVERY_REQUIRED/u);
    assert.equal(fs.existsSync(f.guard), false);
    assert.equal(fs.existsSync(path.join(f.app, '.staging-recovery-required')), false);
    assert.equal(fs.readdirSync(f.root).some((name) => /\.claim-[a-f0-9]{64}\.preparing$/u.test(name)), false);
    for (const name of ['easyboost-posix-session-controls', 'easyboost-staging-deadline-controls']) {
      const directory = path.join(f.root, name);
      if (fs.existsSync(directory)) assert.equal(fs.readdirSync(directory)
        .some((entry) => /^[a-f0-9]{64}$/u.test(entry)), false);
    }
  }
  fs.writeFileSync(path.join(f.app, 'finish'), 'finish\n');
  const next = f.run('first.sh');
  assert.equal(next.status, 0, diagnostic(next.stderr));
  fs.rmSync(f.root, { recursive: true, force: true });
});

test('an exact bound acquisition EEXIST preserves contention75 without retaining transaction authority', {
  skip: process.platform !== 'linux',
}, () => {
  const f = fixture();
  const result = f.run('contended.sh');
  assert.equal(result.status, 75, diagnostic(result.stderr));
  assert.doesNotMatch(result.stderr, /STAGING_TRANSACTION_RECOVERY_REQUIRED/u);
  assert.equal(fs.readFileSync(path.join(f.guard, 'owner'), 'utf8'), 'foreign holder\n');
  assert.deepEqual(fs.readdirSync(f.guard), ['owner']);
  assert.equal(fs.existsSync(path.join(f.app, '.staging-recovery-required')), false);
});

async function killedFixture() {
  const f = fixture();
  const first = f.launch('first.sh', ['old-invocation']);
  try {
    await waitFor(() => fs.existsSync(path.join(f.app, 'ready')),
      () => diagnostic(first.stderr));
    const leaf = processIdentity(Number(fs.readFileSync(path.join(f.app, 'ready'), 'utf8')));
    const shell = processIdentity(Number(fs.readFileSync(path.join(f.app, 'shell-pid'), 'utf8')));
    const groups = [processIdentity(leaf.parentPid), processIdentity(shell.parentPid)];
    fs.writeFileSync(path.join(f.app, 'application-data'), 'must survive\n');
    first.child.kill('SIGKILL');
    await waitFor(() => first.exit, 'original controller must exit');
    await waitFor(() => processIdentity(leaf.pid)?.startTime !== leaf.startTime,
      'original leaf must exit');
    return { ...f, groups };
  } finally {
    if (!first.exit) first.child.kill('SIGKILL');
  }
}

async function nextAfterOwnerSettlement(f, name = 'next.sh', args = [], environment = {}) {
  const until = performance.now() + 5000;
  let result;
  const attempts = [];
  do {
    result = f.run(name, args, environment);
    const message = diagnostic(result.stderr);
    if (!attempts.includes(message) && attempts.length < 5) attempts.push(message);
    if (result.status !== 75) break;
    await new Promise((resolve) => setTimeout(resolve, 50));
  } while (performance.now() < until);
  result.diagnostics = attempts.join('\n');
  return result;
}

test('a pre-journal orphan receives an identity-bound manual recovery marker and replay stays closed', {
  skip: process.platform !== 'linux',
}, async () => {
  const f = await killedFixture();
  assert.equal(fs.existsSync(path.join(f.app, '.staging-recovery-required')), false);
  const next = await nextAfterOwnerSettlement(f);
  assert.equal(next.status, 70, diagnostic(next.stderr));
  const marker = fs.readFileSync(path.join(f.app, '.staging-recovery-required'));
  assert.match(marker.toString(), /recovery_step=orphaned-host-guard\ntransaction_binding=[a-f0-9]{64}\n$/u);
  assert.equal(fs.existsSync(f.guard), false);
  const replay = f.run('next.sh', ['new-invocation']);
  assert.equal(replay.status, 70, diagnostic(replay.stderr));
  assert.deepEqual(fs.readFileSync(path.join(f.app, '.staging-recovery-required')), marker);
  assert.equal(fs.readFileSync(path.join(f.app, 'application-data'), 'utf8'), 'must survive\n');
  await waitFor(() => f.groups.every((identity) => inspectPosixSession(identity).state === 'absent'),
    'original owned groups must settle');
  fs.rmSync(f.root, { recursive: true, force: true });
});

test('explicit original transaction recovery retires its guard before consuming the owning controls', {
  skip: process.platform !== 'linux',
}, async () => {
  const f = await killedFixture();
  await waitFor(() => f.groups.every((identity) => inspectPosixSession(identity).state === 'absent'),
    'original owned groups must settle');
  const recovered = f.run('recover', ['old-invocation']);
  assert.equal(recovered.status, 0, diagnostic(recovered.stderr));
  assert.equal(fs.existsSync(f.guard), false);
  const next = f.run();
  assert.equal(next.status, 70, diagnostic(next.stderr));
  assert.equal(fs.readFileSync(path.join(f.app, 'application-data'), 'utf8'), 'must survive\n');
  fs.rmSync(f.root, { recursive: true, force: true });
});

test('a missing canonical guard is not a retirement receipt for explicit original recovery', {
  skip: process.platform !== 'linux',
}, async () => {
  const f = await killedFixture();
  await waitFor(() => f.groups.every((identity) => inspectPosixSession(identity).state === 'absent'),
    'original owned groups must settle');
  const record = fs.readFileSync(path.join(f.guard, 'staging-transaction.json'));
  const association = JSON.parse(record);
  fs.renameSync(f.guard, `${f.guard}.original`);
  const recovered = f.run('recover', ['old-invocation']);
  assert.notEqual(recovered.status, 0, diagnostic(recovered.stderr));
  assert.equal(fs.existsSync(path.join(association.context.controlDirectory, 'control.json')), true);
  assert.deepEqual(fs.readFileSync(path.join(association.context.controlDirectory,
    'staging-host-guard.json')), record);
  assert.equal(fs.existsSync(association.retirement.path), true);
  assert.equal(f.run().status, 75);
  assert.equal(fs.existsSync(path.join(f.app, '.staging-recovery-required')), false);
  assert.equal(fs.readFileSync(path.join(f.app, 'application-data'), 'utf8'), 'must survive\n');
});

for (const replacement of ['empty', 'nonempty']) {
test(`a ${replacement} canonical replacement at the final claim survives and retains original authority`, {
  skip: process.platform !== 'linux',
}, async () => {
  const f = await killedFixture();
  await waitFor(() => f.groups.every((identity) => inspectPosixSession(identity).state === 'absent'),
    'original owned groups must settle');
  const association = JSON.parse(fs.readFileSync(path.join(f.guard, 'staging-transaction.json')));
  const next = f.run('next.sh', [], { TEST_REPLACE_GUARD_AT_CLAIM: replacement });
  assert.equal(next.status, 75, diagnostic(next.stderr));
  assert.equal(String(fs.statSync(f.guard).ino), fs.readFileSync(`${f.guard}.replacement-inode`, 'utf8'));
  if (replacement === 'empty') assert.deepEqual(fs.readdirSync(f.guard), []);
  else assert.equal(fs.readFileSync(path.join(f.guard, 'foreign'), 'utf8'), 'foreign allocation must survive\n');
  assert.equal(String(fs.statSync(`${f.guard}.original`).ino), association.guardIdentity.ino);
  assert.equal(fs.existsSync(path.join(association.context.controlDirectory, 'control.json')), true);
  assert.equal(fs.existsSync(path.join(f.app, '.staging-recovery-required')), true);
  assert.equal(fs.readFileSync(path.join(f.app, 'application-data'), 'utf8'), 'must survive\n');
  assert.match(next.stderr, /STAGING_TRANSACTION_RECOVERY_REQUIRED/u);
  assert.equal(f.run().status, 75);
});
}

for (const variation of ['legacy', 'foreign-binding', 'guard-ABA', 'app-ABA', 'unbound',
  'guard-record-ABA', 'sidecar-ABA', 'receipt-record-ABA']) {
  test(`an installed entry refuses ${variation} host guard evidence without changing the application`, {
    skip: process.platform !== 'linux',
  }, async () => {
    const f = variation === 'legacy' ? fixture() : await killedFixture();
    if (f.groups) await waitFor(() => f.groups.every((identity) =>
      inspectPosixSession(identity).state === 'absent'), 'original owned groups must settle');
    if (variation === 'legacy') {
      fs.mkdirSync(f.guard, { mode: 0o700 });
      fs.writeFileSync(path.join(f.guard, 'owner'),
        'protocol=easyboost-host-operation-v1\noperation=production-import\nownerPid=1\n', { mode: 0o600 });
      fs.writeFileSync(path.join(f.app, 'application-data'), 'must survive\n');
    } else if (variation === 'foreign-binding') {
      fs.writeFileSync(path.join(f.guard, 'staging-transaction.json'), '{}\n');
    } else if (variation === 'guard-ABA') {
      fs.renameSync(f.guard, `${f.guard}.original`);
      fs.mkdirSync(f.guard, { mode: 0o700 });
      for (const name of fs.readdirSync(`${f.guard}.original`)) {
        fs.copyFileSync(path.join(`${f.guard}.original`, name), path.join(f.guard, name));
      }
    } else if (variation === 'app-ABA') {
      fs.renameSync(f.app, `${f.app}.original`);
      fs.mkdirSync(f.app, { mode: 0o700 });
      fs.writeFileSync(path.join(f.app, 'application-data'), 'must survive\n');
    } else if (variation === 'unbound') {
      fs.unlinkSync(path.join(f.guard, 'staging-transaction.json'));
    } else {
      const binding = path.join(f.guard, 'staging-transaction.json');
      const association = JSON.parse(fs.readFileSync(binding, 'utf8'));
      const target = variation === 'guard-record-ABA' ? binding
        : variation === 'receipt-record-ABA' ? path.join(association.retirement.path, 'association.json')
          : path.join(association.context.controlDirectory, 'staging-host-guard.json');
      const saved = path.join(f.root, `original-${variation}`);
      fs.renameSync(target, saved);
      fs.copyFileSync(saved, target);
    }
    const owner = fs.readFileSync(path.join(f.guard, 'owner'));
    const next = f.run();
    assert.equal(next.status, 75, diagnostic(next.stderr));
    assert.deepEqual(fs.readFileSync(path.join(f.guard, 'owner')), owner);
    assert.equal(fs.existsSync(path.join(f.app, '.staging-recovery-required')), false);
    assert.equal(fs.readFileSync(path.join(f.app, 'application-data'), 'utf8'), 'must survive\n');
    // Refused original authority deliberately remains available for inspection.
  });
}

test('death during guard retirement retains canonical exclusion and original recovery authority', {
  skip: process.platform !== 'linux',
}, async () => {
  const f = await killedFixture();
  const interrupted = await nextAfterOwnerSettlement(f, 'next.sh', [], { TEST_INTERRUPT_RETIREMENT: '1' });
  assert.equal(interrupted.signal, 'SIGKILL', interrupted.diagnostics);
  assert.equal(fs.existsSync(f.guard), true);
  const marker = fs.readFileSync(path.join(f.app, '.staging-recovery-required'));
  const retry = f.run();
  assert.equal(retry.status, 75, diagnostic(retry.stderr));
  assert.deepEqual(fs.readFileSync(path.join(f.app, '.staging-recovery-required')), marker);
  assert.equal(fs.readFileSync(path.join(f.app, 'application-data'), 'utf8'), 'must survive\n');
  const controls = path.join(f.root, 'easyboost-posix-session-controls');
  assert.ok(fs.readdirSync(controls).some((name) => /^[a-f0-9]{64}$/u.test(name)
    && fs.existsSync(path.join(controls, name, 'staging-host-guard.json'))));
});

test('an interrupted association publication leaves the original owning controls and guard fail-closed', {
  skip: process.platform !== 'linux',
}, async () => {
  const f = fixture({ interruptBinding: true });
  fs.writeFileSync(path.join(f.app, 'application-data'), 'must survive\n');
  const first = f.launch();
  await waitFor(() => first.exit, () => diagnostic(first.stderr));
  assert.equal(first.exit.status, 125, diagnostic(first.stderr));
  assert.equal(fs.existsSync(path.join(f.app, 'ready')), false);
  const owner = fs.readFileSync(path.join(f.guard, 'owner'));
  const next = f.run();
  assert.equal(next.status, 75, diagnostic(next.stderr));
  assert.deepEqual(fs.readFileSync(path.join(f.guard, 'owner')), owner);
  assert.equal(fs.existsSync(path.join(f.app, '.staging-recovery-required')), false);
  assert.equal(fs.readFileSync(path.join(f.app, 'application-data'), 'utf8'), 'must survive\n');
  assert.match(first.stderr, /STAGING_TRANSACTION_RECOVERY_REQUIRED/u);
});

test('an app replacement at marker publication receives no marker and retains the original guard', {
  skip: process.platform !== 'linux',
}, async () => {
  const f = await killedFixture();
  await waitFor(() => f.groups.every((identity) => inspectPosixSession(identity).state === 'absent'),
    'original owned groups must settle');
  const owner = fs.readFileSync(path.join(f.guard, 'owner'));
  const next = f.run('next.sh', [], { TEST_REPLACE_APP_AT_MARKER: '1' });
  assert.equal(next.status, 75, diagnostic(next.stderr));
  assert.equal(fs.existsSync(path.join(f.app, '.staging-recovery-required')), false);
  assert.equal(fs.readFileSync(path.join(f.app, 'application-data'), 'utf8'), 'replacement must survive\n');
  assert.equal(fs.readFileSync(path.join(`${f.app}.original`, 'application-data'), 'utf8'), 'must survive\n');
  assert.equal(fs.existsSync(path.join(`${f.app}.original`, '.staging-recovery-required')), true);
  assert.deepEqual(fs.readFileSync(path.join(f.guard, 'owner')), owner);
  assert.match(next.stderr, /STAGING_TRANSACTION_RECOVERY_REQUIRED/u);
});

test('a replacement guard at binding ingress is never adopted or written by the transaction', {
  skip: process.platform !== 'linux',
}, async () => {
  const f = fixture({ replaceGuardAtBind: true });
  const first = f.launch();
  try {
    await waitFor(() => first.exit || fs.existsSync(path.join(f.app, 'ready')),
      () => diagnostic(first.stderr));
    assert.equal(fs.existsSync(path.join(f.app, 'ready')), false,
      'replacement of the acquired allocation must block protected work');
    assert.equal(first.exit.status, 125, diagnostic(first.stderr));
    assert.deepEqual(fs.readdirSync(f.guard), ['owner']);
    assert.equal(fs.existsSync(path.join(f.app, '.staging-recovery-required')), false);
  } finally {
    if (!first.exit) first.child.kill('SIGKILL');
    await waitFor(() => first.exit, 'owned controller must exit');
  }
});
