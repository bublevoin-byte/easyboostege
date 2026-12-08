// Independent, offline real-process diagnostic. Fixture evidence is never deleted here.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  stagingQuiescentMaintenanceEnvironmentValue,
  stagingQuiescentMaintenanceLockBytes,
} from '../../../scripts/staging-quiescent-maintenance.js';

assert.equal(process.platform, 'linux');
const started = performance.now();
const sourceDirectory = fileURLToPath(new URL('../../../scripts/', import.meta.url));
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'easyboost-ci140-crash-'));
const installRoot = path.join(root, 'helpers');
const generation = path.join(installRoot, 'generations', 'a'.repeat(64));
fs.mkdirSync(generation, { recursive: true, mode: 0o700 });
const modules = [
  'posix-session-supervisor.js', 'staging-command-supervisor.js',
  'staging-deadline-control.js', 'staging-quiescent-maintenance.js',
  'staging-transaction-supervisor.js',
];
const sources = {};
for (const name of modules) {
  const bytes = fs.readFileSync(path.join(sourceDirectory, name));
  sources[name] = createHash('sha256').update(bytes).digest('hex');
  fs.writeFileSync(path.join(generation, name), bytes);
}
fs.writeFileSync(path.join(generation, 'package.json'), '{"type":"module"}\n');
const lock = path.join(installRoot, 'maintenance.lock');
const lockBytes = stagingQuiescentMaintenanceLockBytes(installRoot);
fs.writeFileSync(lock, lockBytes, { mode: 0o600 });
const environment = {
  ...process.env,
  TMPDIR: root,
  EASYBOOST_TEST_CRASH_ROOT: root,
  EASYBOOST_STAGING_QUIESCENT_MAINTENANCE:
    stagingQuiescentMaintenanceEnvironmentValue(lockBytes),
};
const lockedNode = [
  'import fcntl, os, sys',
  'fd = os.open(sys.argv[1], os.O_RDWR)',
  'os.dup2(fd, 8, inheritable=True)',
  'if fd != 8: os.close(fd)',
  'fcntl.flock(8, fcntl.LOCK_EX | fcntl.LOCK_NB)',
  'os.execv(sys.argv[2], sys.argv[2:])',
].join('\n');

fs.writeFileSync(path.join(generation, 'payload.mjs'), [
  "import fs from 'node:fs'; import path from 'node:path';",
  "import { readLinuxProcessStartTime } from './staging-command-supervisor.js';",
  "const root = process.env.EASYBOOST_TEST_CRASH_ROOT;",
  "fs.writeFileSync(path.join(root, 'payload-a.json'), JSON.stringify({ pid: process.pid, startTime: readLinuxProcessStartTime(process.pid) }));",
  'const deadline = Date.now() + 30000;',
  "while (!fs.existsSync(path.join(root, 'release-a')) && Date.now() < deadline) {",
  '  await new Promise((resolve) => setTimeout(resolve, 20));',
  '}',
].join('\n'));
fs.writeFileSync(path.join(generation, 'leaf.mjs'), [
  "import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';",
  "import { runSupervisedCommand, readLinuxProcessStartTime } from './staging-command-supervisor.js';",
  'const role = process.argv[2];',
  'const commandRoot = process.env.EASYBOOST_STAGING_COMMAND_CONTROL_ROOT;',
  "if (!commandRoot) throw new Error('operation command root missing');",
  "const fixture = process.env.EASYBOOST_TEST_CRASH_ROOT;",
  'let status; let failed = false;',
  'try {',
  '  const pending = runSupervisedCommand({',
  '    command: process.execPath,',
  "    args: role === 'a' ? [fileURLToPath(new URL('./payload.mjs', import.meta.url))] : ['-e', 'process.exit(0)'],",
  '    timeoutMs: 30000, parentPid: process.pid, parentStartTime: readLinuxProcessStartTime(process.pid),',
  '  });',
  "  const controls = fs.readdirSync(commandRoot).filter((name) => /^[a-f0-9]{64}$/u.test(name));",
  "  if (controls.length !== 1) throw new Error('expected one published default leaf control');",
  '  fs.writeFileSync(path.join(fixture, `leaf-${role}.json`), JSON.stringify({',
  '    pid: process.pid, startTime: readLinuxProcessStartTime(process.pid),',
  '    commandRoot, controlDirectory: path.join(commandRoot, controls[0]),',
  '  }));',
  '  status = await pending;',
  '} catch { failed = true; }',
  'fs.writeFileSync(path.join(fixture, `settled-${role}.json`), JSON.stringify({',
  '  status, failed,',
  '}));',
  'process.exitCode = failed ? 1 : status;',
].join('\n'));
fs.writeFileSync(path.join(generation, 'transaction.sh'), [
  '#!/bin/bash', 'set -euo pipefail', 'script_dir="${BASH_SOURCE[0]%/*}"',
  'node "$script_dir/staging-transaction-supervisor.js" --ready 60 5000',
  'node "$script_dir/leaf.mjs" "$1"',
  'node "$script_dir/staging-transaction-supervisor.js" --request DISARM 0 1 5000',
].join('\n'));
fs.writeFileSync(path.join(generation, 'run.mjs'), [
  "import { fileURLToPath } from 'node:url';",
  "import { runStagingTransaction, recoverStagingTransaction } from './staging-transaction-supervisor.js';",
  'const options = {',
  "  script: fileURLToPath(new URL('./transaction.sh', import.meta.url)), args: [process.argv[2]],",
  '  transactionSeconds: 60, recoverySeconds: 60,',
  '};',
  "if (process.argv[3] === 'recover') {",
  '  try { recoverStagingTransaction(options); console.log(JSON.stringify({ recovered: true })); }',
  '  catch (error) {',
  '    const messages = [];',
  '    const visit = (current, depth = 0) => {',
  '      if (!current || depth > 6) return;',
  "      messages.push(String(current.message).replace(/[0-9a-f]{64}/gu, '[hash]').slice(0, 512));",
  '      visit(current.cause, depth + 1);',
  '      for (const nested of current.errors ?? []) visit(nested, depth + 1);',
  '    };',
  '    visit(error);',
  '    console.log(JSON.stringify({ recovered: false, messages, authorityFields: Object.keys(error.recoveryAuthority ?? {}).sort() }));',
  '    process.exitCode = 125;',
  '  }',
  '} else { process.exitCode = await runStagingTransaction(options); }',
].join('\n'));

function proc(pid) {
  try {
    const bytes = fs.readFileSync(`/proc/${pid}/stat`, 'utf8');
    const fields = bytes.slice(bytes.lastIndexOf(')') + 2).trim().split(/\s+/u);
    assert.equal(Number(bytes.slice(0, bytes.indexOf(' '))), pid);
    return { pid, state: fields[0], parentPid: Number(fields[1]), startTime: fields[19] };
  } catch (error) { if (error.code === 'ENOENT') return null; throw error; }
}
function matches(identity) { return proc(identity.pid)?.startTime === identity.startTime; }
function signalOwned(identity, signal) {
  assert.ok(matches(identity), `owned identity changed before ${signal}`);
  process.kill(identity.pid, signal);
}
async function waitFor(predicate, label, milliseconds = 10000) {
  const deadline = performance.now() + milliseconds;
  while (performance.now() < deadline && performance.now() - started < 49000) {
    const value = predicate();
    if (value) return value;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw new Error(`bounded wait failed: ${label}`);
}
function readMarker(name) {
  try { return JSON.parse(fs.readFileSync(path.join(root, name), 'utf8')); }
  catch (error) { if (error.code === 'ENOENT') return null; throw error; }
}
function launch(role, args = []) {
  const child = spawn('/usr/bin/python3', [
    '-I', '-S', '-c', lockedNode, lock, process.execPath, path.join(generation, 'run.mjs'), role, ...args,
  ], { env: environment, stdio: ['ignore', 'pipe', 'pipe'] });
  const state = { child, identity: proc(child.pid), exit: null, stderr: '', stdout: '' };
  child.stdout.on('data', (bytes) => { state.stdout += bytes; });
  child.stderr.on('data', (bytes) => { state.stderr += bytes; });
  child.once('error', (error) => { state.exit = { error: error.message }; });
  child.once('exit', (status, signal) => { state.exit = { status, signal }; });
  return state;
}
function snapshot(directory) {
  assert.ok(directory.startsWith(`${root}${path.sep}`));
  const result = [];
  const visit = (entry, relative) => {
    const stat = fs.lstatSync(entry, { bigint: true });
    assert.equal(stat.isSymbolicLink(), false);
    result.push({ relative, dev: String(stat.dev), ino: String(stat.ino),
      mode: String(stat.mode), size: String(stat.size), mtime: String(stat.mtimeNs),
      hash: stat.isFile() ? createHash('sha256').update(fs.readFileSync(entry)).digest('hex') : null });
    if (stat.isDirectory()) for (const name of fs.readdirSync(entry).sort()) visit(path.join(entry, name), path.join(relative, name));
  };
  visit(directory, '.');
  return result;
}

let a; let b; let leaf; let payload; let outerWrapper;
const stopped = new Map();
function stop(identity) { signalOwned(identity, 'SIGSTOP'); stopped.set(identity.pid, identity); }
function resume(identity) {
  if (stopped.has(identity.pid) && matches(identity)) signalOwned(identity, 'SIGCONT');
  stopped.delete(identity.pid);
}
const tracked = [];
try {
  a = launch('a');
  assert.ok(a.identity);
  payload = await waitFor(() => readMarker('payload-a.json'), 'A target ready');
  leaf = await waitFor(() => readMarker('leaf-a.json'), 'A default leaf control published');
  let ancestor = proc(leaf.pid);
  for (let depth = 0; depth < 12 && ancestor?.pid !== a.child.pid; depth += 1) {
    tracked.push(ancestor);
    ancestor = proc(ancestor.parentPid);
  }
  assert.equal(ancestor?.pid, a.child.pid, 'leaf must descend from the spawned fd8 owner');
  outerWrapper = tracked.find((identity) => identity.parentPid === a.child.pid);
  assert.ok(outerWrapper, 'the spawned transaction must own its captured wrapper');
  tracked.push(a.identity, payload);
  const ready = JSON.parse(fs.readFileSync(path.join(leaf.controlDirectory, 'ready.proof'), 'utf8'));
  const wrapper = proc(ready.wrapperPid);
  assert.equal(wrapper?.startTime, ready.startTime);
  tracked.push(wrapper);
  assert.equal(proc(payload.pid).parentPid, wrapper.pid, 'target must belong to its real wrapper');
  stop(outerWrapper);
  stop(payload);
  stop(leaf);
  await waitFor(() => proc(leaf.pid)?.state === 'T', 'A controller stopped');
  const before = snapshot(leaf.commandRoot);
  assert.ok(before.some((entry) => entry.relative.endsWith('startup.claim')));
  signalOwned(a.identity, 'SIGKILL');
  await waitFor(() => a.exit, 'A fd8 owner exit');
  assert.equal(a.exit.signal, 'SIGKILL');
  b = launch('b');
  await waitFor(() => b.exit, 'B transaction exit', 6000);
  assert.deepEqual(b.exit, { status: 0, signal: null }, b.stderr);
  const leafB = readMarker('leaf-b.json');
  assert.notEqual(leafB.commandRoot, leaf.commandRoot);
  assert.equal(proc(leaf.pid)?.state, 'T', 'A controller must remain stopped while B completes');
  assert.ok(matches(wrapper), 'A wrapper must remain live during the isolation check');
  assert.ok(matches(payload), 'A target must remain live during the isolation check');
  assert.deepEqual(snapshot(leaf.commandRoot), before, 'B must not mutate A root or active claim');
  assert.deepEqual(fs.readdirSync(leafB.commandRoot), [], 'B must reclaim its own completed retirement');
  resume(leaf);
  resume(outerWrapper);
  // Keep the real target stopped briefly: the outer operation can then kill
  // its controller before the leaf target settles, leaving a genuine crash
  // prefix rather than a successfully completed retirement.
  await waitFor(() => !matches(leaf), 'A resumed controller exits');
  resume(payload);
  fs.writeFileSync(path.join(root, 'release-a'), 'release\n');
  await waitFor(() => tracked.every((identity) => !matches(identity)), 'all tracked A processes absent', 12000);
  const { inspectPosixSession } = await import(pathToFileURL(path.join(generation, 'posix-session-supervisor.js')).href);
  const proof = inspectPosixSession({ processGroupId: ready.processGroupId, sessionId: ready.sessionId, startTime: ready.startTime });
  assert.equal(proof.state, 'absent', 'original leaf group must have real absence proof');
  const prefixBeforeRecovery = snapshot(leaf.commandRoot);
  const recovery = launch('a', ['recover']);
  await waitFor(() => recovery.exit, 'explicit A recovery result', 10000);
  const recoveryObservation = JSON.parse(recovery.stdout.trim());
  if (recovery.exit.status === 125) {
    assert.deepEqual(snapshot(leaf.commandRoot), prefixBeforeRecovery, 'failed explicit recovery must retain the leaf prefix');
  }
  assert.deepEqual(recovery.exit, { status: 0, signal: null },
    JSON.stringify({ observation: recoveryObservation, stderrBytes: Buffer.byteLength(recovery.stderr) }));
  assert.equal(recoveryObservation.recovered, true);
  assert.deepEqual(fs.readdirSync(leaf.commandRoot), []);
  console.log(JSON.stringify({ outcome: 'pass', root, sources, elapsedMs: Math.round(performance.now() - started),
    transactionA: a.exit, transactionB: b.exit, operationRootsDistinct: true,
    oldControllerStoppedAndTargetLiveDuringB: true, oldRootAndClaimUnchanged: true,
    resumedLeafSettlement: { controllerReport: readMarker('settled-a.json'), groupProof: proof.state },
    trackedProcessesAbsent: tracked.length, explicitRecovery: { exit: recovery.exit, observation: recoveryObservation },
    fixtureRetained: true }));
} catch (error) {
  console.error(JSON.stringify({ outcome: 'fail', root, sources, elapsedMs: Math.round(performance.now() - started),
    message: String(error.message).replace(/[0-9a-f]{64}/gu, '[hash]').slice(0, 1500),
    stack: String(error.stack).replace(/[0-9a-f]{64}/gu, '[hash]').slice(0, 2000),
    aExit: a?.exit, bExit: b?.exit, fixtureRetained: true }));
  process.exitCode = 1;
} finally {
  for (const identity of stopped.values()) if (matches(identity)) signalOwned(identity, 'SIGCONT');
  fs.writeFileSync(path.join(root, 'release-a'), 'release\n');
  // The owned container's outer deadline handles unproven descendants. Keep
  // every fixture and retained authority for inspection; never pathname-clean.
}
