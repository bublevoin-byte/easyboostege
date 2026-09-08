import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { pathToFileURL } from 'node:url';

import {
  stagingQuiescentMaintenanceEnvironmentValue,
  stagingQuiescentMaintenanceLockBytes,
} from '../scripts/staging-quiescent-maintenance.js';

const modules = [
  'posix-session-supervisor.js', 'staging-command-supervisor.js',
  'staging-deadline-control.js', 'staging-quiescent-maintenance.js',
  'staging-transaction-supervisor.js',
  'staging-cutover-host-lock.js', 'staging-runtime-authority.js', 'staging-release-archive.js',
];

// Keep the acquiring process alive across exec: the kernel must identify the
// real fd8 flock holder, including inside a PID namespace. No lock verifier or
// controller is replaced in this integration fixture.
const lockedNode = [
  'import fcntl, os, sys',
  'fd = os.open(sys.argv[1], os.O_RDWR)',
  'os.dup2(fd, 8, inheritable=True)',
  'if fd != 8: os.close(fd)',
  'fcntl.flock(8, fcntl.LOCK_EX | fcntl.LOCK_NB)',
  'os.execv(sys.argv[2], sys.argv[2:])',
].join('\n');

function createFixture({ timeout = 60_000 } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'easyboost-controller-lifecycle-'));
  const installRoot = path.join(root, 'helpers');
  const generation = path.join(installRoot, 'generations', 'a'.repeat(64));
  fs.mkdirSync(generation, { recursive: true, mode: 0o700 });
  for (const name of modules) fs.copyFileSync(path.resolve('scripts', name), path.join(generation, name));
  fs.writeFileSync(path.join(generation, 'package.json'), '{"type":"module"}\n');
  const lock = path.join(installRoot, 'maintenance.lock');
  const lockBytes = stagingQuiescentMaintenanceLockBytes(installRoot);
  fs.writeFileSync(lock, lockBytes, { mode: 0o600 });
  const environment = {
    ...process.env,
    EASYBOOST_STAGING_QUIESCENT_MAINTENANCE:
      stagingQuiescentMaintenanceEnvironmentValue(lockBytes),
    TMPDIR: root,
  };
  let settled = true;
  const run = (program, args = []) => {
    settled = false;
    const result = spawnSync('/usr/bin/python3', [
      '-I', '-S', '-c', lockedNode, lock, process.execPath,
      path.join(generation, program), ...args,
    ], { encoding: 'utf8', env: environment, timeout });
    settled = result.status === 0 && result.signal === null && result.error === undefined;
    return result;
  };
  const launch = (program, args = []) => {
    settled = false;
    const child = spawn('/usr/bin/python3', [
      '-I', '-S', '-c', lockedNode, lock, process.execPath,
      path.join(generation, program), ...args,
    ], { env: environment, stdio: ['ignore', 'pipe', 'pipe'] });
    const result = { child, exit: null, stderr: '', stdout: '' };
    child.stdout.on('data', (bytes) => { result.stdout += bytes; });
    child.stderr.on('data', (bytes) => { result.stderr += bytes; });
    child.once('error', (error) => { result.exit = { error: error.message }; });
    child.once('exit', (status, signal) => { result.exit = { status, signal }; });
    return result;
  };
  return { generation, root, run, launch, markSettled() { settled = true; }, cleanup() {
    if (settled) fs.rmSync(root, { recursive: true, force: true });
  } };
}

test('completed staging transactions retire their leaf commands before the next operation fills the fixed namespace', {
  skip: process.platform !== 'linux',
}, () => {
  // A bounded diagnostic mode replaces the filesystem replay with >1024 real
  // commands across operations. The default regression stays small and fast.
  const realCommands = Number(process.env.EASYBOOST_TEST_CONTROLLER_REAL_COMMANDS ?? '1');
  assert.ok(Number.isSafeInteger(realCommands) && realCommands >= 1 && realCommands <= 512);
  const transactionSeconds = realCommands === 1 ? 60 : 300;
  const { generation, root, run, cleanup } = createFixture({
    timeout: realCommands === 1 ? 60_000 : 300_000,
  });
  try {
    fs.writeFileSync(path.join(generation, 'leaf.mjs'), [
      "import assert from 'node:assert/strict';",
      "import { createHash } from 'node:crypto';",
      "import fs from 'node:fs';",
      "import os from 'node:os';",
      "import path from 'node:path';",
      "import { runSupervisedCommand, readLinuxProcessStartTime } from './staging-command-supervisor.js';",
      "import { cleanupPosixSessionRetirementTombstone } from './posix-session-supervisor.js';",
      `for (let index = 0; index < ${realCommands}; index += 1) {`,
      'const status = await runSupervisedCommand({',
      "  command: process.execPath, args: ['-e', 'process.exit(0)'],",
      '  timeoutMs: 5000, parentPid: process.pid, parentStartTime: readLinuxProcessStartTime(process.pid),',
      '});',
      'assert.equal(status, 0);',
      '}',
      "const root = process.env.EASYBOOST_STAGING_COMMAND_CONTROL_ROOT ?? path.join(os.tmpdir(), 'easyboost-posix-session-controls');",
      `if (process.argv[2] === 'seed' && ${realCommands} === 1) {`,
      // Replay a bounded pre-existing filesystem state from ONE genuine command,
      // avoiding 1022 unrelated process launches. Every copied payload has its
      // real inode bound into a canonical reservation, then the public replay
      // boundary validates it without maintenance authority or deletion.
      "  const template = fs.readdirSync(root).find((name) => name.endsWith('.tombstone'));",
      "  const record = JSON.parse(fs.readFileSync(path.join(root, template, 'reservation.claim'), 'utf8'));",
      '  let count = 1;',
      '  for (let index = 0; count < 1023; index += 1) {',
      "    const token = createHash('sha256').update(`easyboost-staging-quarantine-slot-v1\\0${index}`).digest('hex');",
      '    const name = `.easyboost-staging-quarantine-slot.${token}.tombstone`;',
      '    if (name === template) continue;',
      '    const container = path.join(root, name);',
      '    fs.mkdirSync(container, { mode: 0o700 });',
      "    fs.cpSync(path.join(root, template, 'payload'), path.join(container, 'payload'), { recursive: true });",
      "    const stat = fs.lstatSync(path.join(container, 'payload'));",
      '    const replay = { ...record, sourceDev: String(stat.dev), sourceIno: String(stat.ino), tombstone: name };',
      "    fs.writeFileSync(path.join(container, 'reservation.claim'), `${JSON.stringify(replay)}\\n`, { mode: 0o600 });",
      '    assert.equal(cleanupPosixSessionRetirementTombstone({',
      '      controlDirectory: path.join(root, record.sourceName), reservationOwner: replay.owner,',
      '      sourceDev: replay.sourceDev, sourceIno: replay.sourceIno, tombstone: container,',
      '    }), true);',
      '    count += 1;',
      '  }',
      '}',
      "if (process.argv[2] === 'seed') fs.writeFileSync(path.join(os.tmpdir(), 'leaf-root'), root);",
    ].join('\n'));
    fs.writeFileSync(path.join(generation, 'transaction.sh'), [
      '#!/bin/bash', 'set -euo pipefail',
      'script_dir="${BASH_SOURCE[0]%/*}"',
      `node "$script_dir/staging-transaction-supervisor.js" --ready ${transactionSeconds} 5000`,
      'node "$script_dir/leaf.mjs" "$1"',
      'if [ "$1" = next ]; then node "$script_dir/leaf.mjs" next; fi',
      'node "$script_dir/staging-transaction-supervisor.js" --request DISARM 0 1 5000',
    ].join('\n'));
    fs.writeFileSync(path.join(generation, 'run.mjs'), [
      "import { fileURLToPath } from 'node:url';",
      "import { runStagingTransaction } from './staging-transaction-supervisor.js';",
      'process.exitCode = await runStagingTransaction({',
      "  script: fileURLToPath(new URL('./transaction.sh', import.meta.url)), args: [process.argv[2]],",
      `  transactionSeconds: ${transactionSeconds}, recoverySeconds: 60,`,
      '});',
    ].join('\n'));
    const seeded = run('run.mjs', ['seed']);
    assert.equal(seeded.error, undefined);
    assert.equal(seeded.status, 0, seeded.stderr);
    const next = run('run.mjs', ['next']);
    assert.equal(next.error, undefined);
    assert.equal(next.status, 0, next.stderr);
    const leafRoot = fs.readFileSync(path.join(root, 'leaf-root'), 'utf8');
    assert.deepEqual(fs.readdirSync(leafRoot), [],
      'the completed operation must reclaim its real retired leaf payloads');
  } finally {
    cleanup();
  }
});

function ownedProcess(pid) {
  try {
    const bytes = fs.readFileSync(`/proc/${pid}/stat`, 'utf8');
    const fields = bytes.slice(bytes.lastIndexOf(')') + 2).trim().split(/\s+/u);
    assert.equal(Number(bytes.slice(0, bytes.indexOf(' '))), pid);
    return { pid, state: fields[0], parentPid: Number(fields[1]), startTime: fields[19] };
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }
}

async function waitForController(predicate, label, milliseconds = 10_000) {
  const deadline = performance.now() + milliseconds;
  while (performance.now() < deadline) {
    const value = predicate();
    if (value) return value;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw new Error(`bounded controller wait failed: ${label}`);
}

function controllerSnapshot(directory) {
  const result = [];
  const visit = (entry, relative) => {
    const stat = fs.lstatSync(entry, { bigint: true });
    assert.equal(stat.isSymbolicLink(), false);
    result.push({ relative, dev: String(stat.dev), ino: String(stat.ino),
      mode: String(stat.mode), size: String(stat.size), mtime: String(stat.mtimeNs),
      hash: stat.isFile() ? createHash('sha256').update(fs.readFileSync(entry)).digest('hex') : null });
    if (stat.isDirectory()) {
      for (const name of fs.readdirSync(entry).sort()) visit(path.join(entry, name), path.join(relative, name));
    }
  };
  visit(directory, '.');
  return result;
}

test('a crashed transaction isolates live CLI leaves and explicitly recovers them after their own absence proof', {
  skip: process.platform !== 'linux',
}, async () => {
  const { generation, root, launch, markSettled, cleanup } = createFixture();
  const stopped = new Map();
  const matches = (identity) => ownedProcess(identity.pid)?.startTime === identity.startTime;
  const signalOwned = (identity, signal) => {
    assert.ok(matches(identity), `owned identity changed before ${signal}`);
    process.kill(identity.pid, signal);
  };
  const stop = (identity) => { signalOwned(identity, 'SIGSTOP'); stopped.set(identity.pid, identity); };
  const resume = (identity) => {
    if (stopped.has(identity.pid) && matches(identity)) signalOwned(identity, 'SIGCONT');
    stopped.delete(identity.pid);
  };
  try {
    fs.writeFileSync(path.join(generation, 'payload.mjs'), [
      "import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';",
      "if (process.argv[2] === 'a') {",
      "  fs.writeFileSync(path.join(os.tmpdir(), 'payload-a'), String(process.pid));",
      '  const deadline = Date.now() + 30000;',
      "  while (!fs.existsSync(path.join(os.tmpdir(), 'release-a')) && Date.now() < deadline) {",
      '    await new Promise((resolve) => setTimeout(resolve, 20));',
      '  }',
      '}',
    ].join('\n'));
    fs.writeFileSync(path.join(generation, 'transaction.sh'), [
      '#!/bin/bash', 'set -euo pipefail', 'script_dir="${BASH_SOURCE[0]%/*}"',
      'node "$script_dir/staging-transaction-supervisor.js" --ready 60 5000',
      'printf "%s" "$EASYBOOST_STAGING_COMMAND_CONTROL_ROOT" > "$TMPDIR/leaf-$1-root"',
      'node "$script_dir/staging-command-supervisor.js" 30 "$$" -- node "$script_dir/payload.mjs" "$1"',
      'node "$script_dir/staging-transaction-supervisor.js" --request DISARM 0 1 5000',
    ].join('\n'));
    fs.writeFileSync(path.join(generation, 'run.mjs'), [
      "import { fileURLToPath } from 'node:url';",
      "import { runStagingTransaction, recoverStagingTransaction } from './staging-transaction-supervisor.js';",
      "const options = { script: fileURLToPath(new URL('./transaction.sh', import.meta.url)),",
      '  args: [process.argv[2]], transactionSeconds: 60, recoverySeconds: 60 };',
      "if (process.argv[3] === 'recover') recoverStagingTransaction(options);",
      'else process.exitCode = await runStagingTransaction(options);',
    ].join('\n'));
    const a = launch('run.mjs', ['a']);
    const owner = ownedProcess(a.child.pid);
    await waitForController(() => fs.existsSync(path.join(root, 'payload-a')), 'A target ready');
    const payload = ownedProcess(Number(fs.readFileSync(path.join(root, 'payload-a'), 'utf8')));
    const commandRoot = fs.readFileSync(path.join(root, 'leaf-a-root'), 'utf8');
    const leafDirectory = path.join(commandRoot, fs.readdirSync(commandRoot).find((name) => /^[0-9a-f]{64}$/u.test(name)));
    const ready = JSON.parse(fs.readFileSync(path.join(leafDirectory, 'ready.proof'), 'utf8'));
    const wrapper = ownedProcess(ready.wrapperPid);
    assert.equal(wrapper.startTime, ready.startTime);
    assert.equal(payload.parentPid, wrapper.pid);
    const leaf = ownedProcess(wrapper.parentPid);
    const tracked = [payload, wrapper, owner];
    let ancestor = leaf;
    for (let depth = 0; depth < 12 && ancestor?.pid !== owner.pid; depth += 1) {
      tracked.push(ancestor);
      ancestor = ownedProcess(ancestor.parentPid);
    }
    assert.equal(ancestor?.pid, owner.pid);
    const outerWrapper = tracked.find((identity) => identity.parentPid === owner.pid);
    assert.ok(outerWrapper);
    stop(outerWrapper);
    stop(payload);
    stop(leaf);
    await waitForController(() => ownedProcess(leaf.pid)?.state === 'T', 'A controller stopped');
    const before = controllerSnapshot(commandRoot);
    assert.ok(before.some((entry) => entry.relative.endsWith('startup.claim')));
    signalOwned(owner, 'SIGKILL');
    await waitForController(() => a.exit, 'A fd8 owner exit');
    assert.equal(a.exit.signal, 'SIGKILL');
    const b = launch('run.mjs', ['b']);
    await waitForController(() => b.exit, 'B transaction exit');
    assert.deepEqual(b.exit, { status: 0, signal: null }, b.stderr);
    const bRoot = fs.readFileSync(path.join(root, 'leaf-b-root'), 'utf8');
    assert.notEqual(bRoot, commandRoot);
    assert.equal(ownedProcess(leaf.pid)?.state, 'T');
    assert.ok(matches(payload) && matches(wrapper));
    assert.deepEqual(controllerSnapshot(commandRoot), before);
    assert.deepEqual(fs.readdirSync(bRoot), []);
    resume(leaf);
    resume(outerWrapper);
    await waitForController(() => !matches(leaf), 'A controller exits');
    resume(payload);
    fs.writeFileSync(path.join(root, 'release-a'), 'release\n');
    await waitForController(() => tracked.every((identity) => !matches(identity)), 'all captured A processes absent');
    const { inspectPosixSession } = await import(pathToFileURL(path.join(generation, 'posix-session-supervisor.js')).href);
    assert.equal(inspectPosixSession({ processGroupId: ready.processGroupId,
      sessionId: ready.sessionId, startTime: ready.startTime }).state, 'absent');
    assert.ok(fs.existsSync(leafDirectory), 'the interrupted leaf must require genuine recovery');
    const recovery = launch('run.mjs', ['a', 'recover']);
    await waitForController(() => recovery.exit, 'explicit A recovery');
    assert.deepEqual(recovery.exit, { status: 0, signal: null }, recovery.stderr);
    assert.deepEqual(fs.readdirSync(commandRoot), []);
    assert.ok(tracked.every((identity) => !matches(identity)));
    markSettled();
  } finally {
    for (const identity of stopped.values()) {
      if (matches(identity)) signalOwned(identity, 'SIGCONT');
    }
    fs.writeFileSync(path.join(root, 'release-a'), 'release\n');
    cleanup();
  }
});

function writeRecoveryFixture(generation, { foreign = false, removeBinding = false } = {}) {
  if (removeBinding) {
    fs.writeFileSync(path.join(generation, 'remove-binding.mjs'), [
      "import fs from 'node:fs';",
      "import path from 'node:path';",
      'const root = process.env.EASYBOOST_STAGING_COMMAND_CONTROL_ROOT;',
      "const directory = path.join(path.dirname(root), path.basename(root).slice('.staging-command-controls.'.length));",
      "const file = path.join(directory, 'control.json');",
      "const record = JSON.parse(fs.readFileSync(file, 'utf8'));",
      'delete record.commandControlRoot;',
      "fs.writeFileSync(file, `${JSON.stringify(record)}\\n`);",
    ].join('\n'));
  }
  fs.writeFileSync(path.join(generation, 'transaction.sh'), [
    '#!/bin/bash', 'set -euo pipefail',
    'script_dir="${BASH_SOURCE[0]%/*}"',
    'node "$script_dir/staging-transaction-supervisor.js" --ready 60 5000',
    'node "$script_dir/staging-command-supervisor.js" 5 "$$" -- node -e "process.exit(0)"',
    ...(foreign || removeBinding ? [
      ...(foreign ? ['printf must-survive > "$EASYBOOST_STAGING_COMMAND_CONTROL_ROOT/foreign"'] : []),
      ...(removeBinding ? ['node "$script_dir/remove-binding.mjs"'] : []),
      'node "$script_dir/staging-transaction-supervisor.js" --request DISARM 0 1 5000',
    ] : ['exit 1']),
  ].join('\n'));
  fs.writeFileSync(path.join(generation, 'run.mjs'), [
    "import { fileURLToPath } from 'node:url';",
    "import { runStagingTransaction, recoverStagingTransaction } from './staging-transaction-supervisor.js';",
    'const options = {',
    "  script: fileURLToPath(new URL('./transaction.sh', import.meta.url)),",
    '  transactionSeconds: 60, recoverySeconds: 60,',
    '};',
    "if (process.argv[2] === 'recover') {",
    '  try {',
    '    recoverStagingTransaction({ ...options, recoveryAuthority: JSON.parse(process.argv[3]) });',
    '  } catch (error) {',
    '    console.log(JSON.stringify(error.recoveryAuthority));',
    '    process.exitCode = 125;',
    '  }',
    '} else {',
    '  process.exitCode = await runStagingTransaction({ ...options,',
    '    reportRecoveryRequired(authority) { console.log(JSON.stringify(authority)); },',
    '  });',
    '}',
  ].join('\n'));
}

test('explicit transaction recovery reclaims completed leaf controls before consuming the outer handoffs', {
  skip: process.platform !== 'linux',
}, () => {
  const { generation, run, cleanup } = createFixture();
  try {
    writeRecoveryFixture(generation);
    const failed = run('run.mjs');
    assert.equal(failed.status, 125, failed.stderr);
    const retained = JSON.parse(failed.stdout.trim());
    const specification = JSON.parse(fs.readFileSync(path.join(
      retained.posixSessionControlDirectory, 'control.json',
    ), 'utf8'));
    assert.equal(fs.readdirSync(specification.commandControlRoot.path).length, 1);
    const recovered = run('run.mjs', ['recover', JSON.stringify(retained)]);
    assert.equal(recovered.error, undefined);
    assert.equal(recovered.status, 0, `${recovered.stdout}\n${recovered.stderr}`);
    assert.deepEqual(fs.readdirSync(specification.commandControlRoot.path), []);
    assert.equal(fs.existsSync(retained.posixSessionControlDirectory), false);
    assert.equal(fs.existsSync(retained.deadlineControlDirectory), false);
  } finally {
    cleanup();
  }
});

test('explicit transaction recovery replays a leaf retirement into its original reserved slot', {
  skip: process.platform !== 'linux',
}, () => {
  const { generation, run, cleanup } = createFixture();
  try {
    writeRecoveryFixture(generation);
    fs.writeFileSync(path.join(generation, 'reserved-leaf.mjs'), [
      "import assert from 'node:assert/strict'; import { spawnSync } from 'node:child_process';",
      "import { createPosixSessionControl } from './posix-session-supervisor.js';",
      'const leaf = createPosixSessionControl({',
      "  controlKey: 'reserved-leaf', controlRoot: process.env.EASYBOOST_STAGING_COMMAND_CONTROL_ROOT,",
      '  retainRecoveryControlKey: true,',
      // Fail only the external no-replace process boundary after the real
      // durable reservation. No controller, filesystem or lease is mocked.
      "  runNoReplaceMove() { return spawnSync('/usr/bin/false', [], { stdio: 'ignore' }); },",
      '});',
      'assert.throws(() => leaf.dispose({ force: true }), (error) => !!error.recoveryAuthority?.tombstone);',
    ].join('\n'));
    fs.writeFileSync(path.join(generation, 'transaction.sh'), [
      '#!/bin/bash', 'set -euo pipefail', 'script_dir="${BASH_SOURCE[0]%/*}"',
      'node "$script_dir/staging-transaction-supervisor.js" --ready 60 5000',
      'node "$script_dir/reserved-leaf.mjs"',
      'exit 1',
    ].join('\n'));
    const failed = run('run.mjs');
    assert.equal(failed.status, 125, failed.stderr);
    const retained = JSON.parse(failed.stdout.trim());
    const specification = JSON.parse(fs.readFileSync(path.join(
      retained.posixSessionControlDirectory, 'control.json',
    ), 'utf8'));
    const commandRoot = specification.commandControlRoot.path;
    const slot = fs.readdirSync(commandRoot).find((name) => name.endsWith('.tombstone'));
    assert.deepEqual(fs.readdirSync(path.join(commandRoot, slot)), ['reservation.claim']);
    assert.equal(fs.readdirSync(commandRoot).length, 2);
    const foreign = path.join(commandRoot, 'foreign');
    fs.writeFileSync(foreign, 'fixture-owned unknown evidence', { mode: 0o600 });
    const before = controllerSnapshot(commandRoot);
    const refused = run('run.mjs', ['recover', JSON.stringify(retained)]);
    assert.equal(refused.status, 125, refused.stderr);
    assert.deepEqual(controllerSnapshot(commandRoot), before,
      'unknown evidence must prevent even a partial reservation replay');
    const handoffs = JSON.parse(refused.stdout.trim());
    // Remove only this known fixture injection; no production recovery path
    // is authorized to delete it, and the leaf was never launched.
    fs.unlinkSync(foreign);
    const recovered = run('run.mjs', ['recover', JSON.stringify(handoffs)]);
    assert.equal(recovered.status, 0, `${recovered.stdout}\n${recovered.stderr}`);
    assert.deepEqual(fs.readdirSync(commandRoot), []);
    assert.equal(fs.existsSync(retained.posixSessionControlDirectory), false);
    assert.equal(fs.existsSync(retained.deadlineControlDirectory), false);
  } finally {
    cleanup();
  }
});

test('deleting the recorded leaf binding cannot downgrade a scoped transaction to legacy recovery', {
  skip: process.platform !== 'linux',
}, () => {
  const { generation, run, cleanup } = createFixture();
  try {
    writeRecoveryFixture(generation, { removeBinding: true });
    const failed = run('run.mjs');
    assert.equal(failed.status, 125, failed.stderr);
    const retained = JSON.parse(failed.stdout.trim());
    const leafRoot = path.join(path.dirname(retained.posixSessionControlDirectory),
      `.staging-command-controls.${path.basename(retained.posixSessionControlDirectory)}`);
    const names = fs.readdirSync(leafRoot);
    assert.equal(names.length, 1);
    const recovery = run('run.mjs', ['recover', JSON.stringify(retained)]);
    assert.equal(recovery.status, 125, `${recovery.stdout}\n${recovery.stderr}`);
    assert.deepEqual(fs.readdirSync(leafRoot), names);
    assert.ok(fs.existsSync(retained.posixSessionControlDirectory));
    assert.ok(fs.existsSync(retained.deadlineControlDirectory));
  } finally {
    cleanup();
  }
});

test('a new outer control cannot adopt a nonempty unbound command root', {
  skip: process.platform !== 'linux',
}, () => {
  const { generation, run, cleanup } = createFixture();
  try {
    fs.writeFileSync(path.join(generation, 'unbound.mjs'), [
      "import assert from 'node:assert/strict';",
      "import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';",
      "import { createPosixSessionControl } from './posix-session-supervisor.js';",
      "const options = { controlKey: 'outer', controlRoot: path.join(os.tmpdir(), 'sessions'), createCommandControlRoot: true };",
      'const prior = createPosixSessionControl(options);',
      'const outer = prior.specification.controlDirectory;',
      'const root = prior.specification.commandControlRoot.path;',
      'prior.dispose({ force: true });',
      "const foreign = createPosixSessionControl({ controlKey: 'foreign', controlRoot: root, retainRecoveryControlKey: true });",
      'foreign.dispose({ force: true });',
      'const before = fs.readdirSync(root);',
      'assert.throws(() => createPosixSessionControl(options));',
      "assert.equal(fs.existsSync(path.join(outer, 'control.json')), false, 'unbound contents must never acquire a trusted outer binding');",
      'assert.deepEqual(fs.readdirSync(root), before);',
    ].join('\n'));
    const result = run('unbound.mjs');
    assert.equal(result.status, 0, result.stderr);
  } finally {
    cleanup();
  }
});

test('a resumed reserved deadline retirement still reclaims its scoped leaf controls', {
  skip: process.platform !== 'linux',
}, () => {
  const { generation, run, cleanup } = createFixture();
  try {
    fs.writeFileSync(path.join(generation, 'deferred.mjs'), [
      "import assert from 'node:assert/strict'; import { createHash } from 'node:crypto';",
      "import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';",
      "import { createPosixSessionControl, recoverPosixSessionControl } from './posix-session-supervisor.js';",
      "import { createStagingDeadlineMailbox } from './staging-deadline-control.js';",
      "import { recoverStagingTransaction } from './staging-transaction-supervisor.js';",
      "const script = path.join(os.tmpdir(), 'transaction.sh');",
      "const key = `${path.resolve(script)}:[]`;",
      "const deadlineRoot = path.join(os.tmpdir(), 'deadlines');",
      "const sessionRoot = path.join(os.tmpdir(), 'sessions');",
      'const deadlineKey = `staging-deadline:${key}`;',
      'const sessionKey = `staging-transaction:${key}`;',
      "const deadlineDirectory = path.join(deadlineRoot, createHash('sha256').update(deadlineKey).digest('hex'));",
      "const mailbox = createStagingDeadlineMailbox({ controlKey: deadlineKey, controlRoot: deadlineRoot, token: 'a'.repeat(64) });",
      'let interrupted;',
      'assert.throws(() => mailbox.dispose({ beforeRetirementValidation() {',
      "  throw new Error('interrupt reserved deadline retirement');",
      '} }), (error) => { interrupted = error.recoveryAuthority; return !!interrupted.recoveryHandoff; });',
      'const outer = createPosixSessionControl({ controlKey: sessionKey, controlRoot: sessionRoot, createCommandControlRoot: true });',
      'const commandRoot = outer.specification.commandControlRoot.path;',
      "createPosixSessionControl({ controlKey: 'completed-leaf', controlRoot: commandRoot, retainRecoveryControlKey: true }).dispose({ force: true });",
      'const session = recoverPosixSessionControl({ controlKey: sessionKey, controlRoot: sessionRoot,',
      '  permitIncompleteRetirement: true, recoveryScope: deadlineDirectory, retire: false });',
      "const foreign = process.argv[2] === 'foreign';",
      "if (foreign) fs.writeFileSync(path.join(commandRoot, 'foreign'), 'must-survive');",
      'let failure;',
      'try { recoverStagingTransaction({ script, deadlineControlRoot: deadlineRoot, sessionControlRoot: sessionRoot,',
      '  recoveryAuthority: {',
      "    protocol: 'easyboost-staging-transaction-recovery-v1',",
      '    deadlineControlDirectory: deadlineDirectory, deadlineRecoveryHandoff: interrupted.recoveryHandoff,',
      '    deadlineRetirementAuthority: { controlDirectory: interrupted.controlDirectory, tombstone: interrupted.tombstone },',
      '    posixSessionControlDirectory: outer.specification.controlDirectory, posixSessionRecoveryHandoff: session.recoveryHandoff,',
      '  },',
      '}); } catch (error) { failure = error; }',
      'if (foreign) {',
      '  assert.equal(failure?.exitCode, 125);',
      '  assert.equal(failure.recoveryAuthority.deadlineControlDirectory, null);',
      '  assert.ok(failure.recoveryAuthority.posixSessionRecoveryHandoff);',
      '  assert.equal(fs.existsSync(outer.specification.controlDirectory), true);',
      "  assert.equal(fs.readFileSync(path.join(commandRoot, 'foreign'), 'utf8'), 'must-survive');",
      '  assert.equal(fs.readdirSync(commandRoot).length, 2);',
      '} else {',
      '  assert.equal(failure, undefined);',
      '  assert.deepEqual(fs.readdirSync(commandRoot), []);',
      '  assert.equal(fs.existsSync(outer.specification.controlDirectory), false);',
      '}',
      'assert.equal(fs.existsSync(deadlineDirectory), false);',
    ].join('\n'));
    const result = run('deferred.mjs');
    assert.equal(result.status, 0, result.stderr);
    const refused = run('deferred.mjs', ['foreign']);
    assert.equal(refused.status, 0, refused.stderr);
  } finally {
    cleanup();
  }
});

test('unresolved leaf evidence and an ABA root replacement retain both outer recovery authorities', {
  skip: process.platform !== 'linux',
}, () => {
  const { generation, run, cleanup } = createFixture();
  try {
    writeRecoveryFixture(generation, { foreign: true });
    const failed = run('run.mjs');
    assert.equal(failed.status, 125, failed.stderr);
    const retained = JSON.parse(failed.stdout.trim());
    const specification = JSON.parse(fs.readFileSync(path.join(
      retained.posixSessionControlDirectory, 'control.json',
    ), 'utf8'));
    const commandRoot = specification.commandControlRoot.path;
    assert.equal(fs.readFileSync(path.join(commandRoot, 'foreign'), 'utf8'), 'must-survive');
    const recovery = run('run.mjs', ['recover', JSON.stringify(retained)]);
    assert.equal(recovery.status, 125, recovery.stderr);
    const handoffs = JSON.parse(recovery.stdout.trim());
    assert.ok(handoffs.posixSessionRecoveryHandoff);
    assert.ok(handoffs.deadlineRecoveryHandoff);
    assert.equal(fs.readdirSync(commandRoot).length, 2,
      'unknown evidence prevents even a partial sweep of the completed retirement');
    fs.renameSync(commandRoot, `${commandRoot}.retained`);
    fs.mkdirSync(commandRoot, { mode: 0o700 });
    fs.writeFileSync(path.join(commandRoot, 'successor'), 'must-survive', { mode: 0o600 });
    const replaced = run('run.mjs', ['recover', JSON.stringify(handoffs)]);
    assert.equal(replaced.status, 125, replaced.stderr);
    const stillRetained = JSON.parse(replaced.stdout.trim());
    assert.ok(stillRetained.posixSessionRecoveryHandoff);
    assert.ok(stillRetained.deadlineRecoveryHandoff);
    assert.equal(fs.readFileSync(path.join(commandRoot, 'successor'), 'utf8'), 'must-survive');
    assert.ok(fs.existsSync(retained.posixSessionControlDirectory));
    assert.ok(fs.existsSync(retained.deadlineControlDirectory));
  } finally {
    // Failed/uncertain fixtures intentionally remain, including their exact
    // recovery evidence. The owning isolated environment may remove them.
    cleanup();
  }
});
