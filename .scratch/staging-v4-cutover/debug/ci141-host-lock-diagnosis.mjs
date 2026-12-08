// [DEBUG-ci141-host-lock] Offline, public transaction/common-shell diagnostic.
// Keeps every fixture and retained authority. No production source is modified.
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import {
  stagingQuiescentMaintenanceEnvironmentValue,
  stagingQuiescentMaintenanceLockBytes,
} from '../../../scripts/staging-quiescent-maintenance.js';
import { inspectPosixSession } from '../../../scripts/posix-session-supervisor.js';

assert.equal(process.platform, 'linux');
const [runtimeMode = 'descriptor', cleanupMode = 'early', termination = 'kill'] = process.argv.slice(2);
assert.ok(['descriptor', 'developer'].includes(runtimeMode));
assert.ok(['early', 'recovery'].includes(cleanupMode));
assert.ok(['kill', 'normal'].includes(termination));
const started = performance.now();
const source = fileURLToPath(new URL('../../../scripts/', import.meta.url));
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'easyboost-ci141-host-lock-'));
const installRoot = path.join(root, 'helpers');
const generation = path.join(installRoot, 'generations', 'a'.repeat(64));
fs.mkdirSync(generation, { recursive: true, mode: 0o700 });
const modules = ['posix-session-supervisor.js', 'staging-command-supervisor.js',
  'staging-deadline-control.js', 'staging-quiescent-maintenance.js',
  'staging-transaction-supervisor.js', 'staging-release-common.sh'];
const sources = {};
for (const name of modules) {
  const bytes = fs.readFileSync(path.join(source, name));
  sources[name] = createHash('sha256').update(bytes).digest('hex');
  fs.writeFileSync(path.join(generation, name), bytes);
}
fs.writeFileSync(path.join(generation, 'package.json'), '{"type":"module"}\n');
const nodeCopy = path.join(root, 'node');
fs.copyFileSync(process.execPath, nodeCopy);
fs.chmodSync(nodeCopy, 0o555);
const nodeDigest = createHash('sha256').update(fs.readFileSync(nodeCopy)).digest('hex');
const maintenanceLock = path.join(installRoot, 'maintenance.lock');
const maintenanceBytes = stagingQuiescentMaintenanceLockBytes(installRoot);
fs.writeFileSync(maintenanceLock, maintenanceBytes, { mode: 0o600 });
const hostLock = path.join(root, 'host-operation.lock');
const releaseLock = path.join(root, 'release.lock');
fs.writeFileSync(releaseLock, '', { mode: 0o600 });
const environment = {
  ...process.env,
  PATH: `${root}:${process.env.PATH}`,
  TMPDIR: root,
  EASYBOOST_TEST_CI141_ROOT: root,
  EASYBOOST_TEST_CI141_NODE_DIGEST: nodeDigest,
  EASYBOOST_TEST_CI141_RUNTIME_MODE: runtimeMode,
  EASYBOOST_HOST_OPERATION_LOCK_DIR: hostLock,
  EASYBOOST_STAGING_QUIESCENT_MAINTENANCE:
    stagingQuiescentMaintenanceEnvironmentValue(maintenanceBytes),
};

const deploySource = fs.readFileSync(path.join(source, 'staging-deploy.sh'), 'utf8').replace(/\r\n/gu, '\n');
sources['staging-deploy.sh'] = createHash('sha256').update(fs.readFileSync(path.join(source, 'staging-deploy.sh'))).digest('hex');
const earlyCleanup = deploySource.match(/release_early_host_operation_lock\(\) \{[\s\S]*?\n\}/u)?.[0];
assert.ok(earlyCleanup, 'exact production early cleanup must be extractable');
const recoveryPrefix = deploySource.slice(deploySource.indexOf('cleanup() {\n'),
  deploySource.indexOf('  if [ "$primary_status" -ne 0 ] && [ "$authority_violation"'));
assert.ok(recoveryPrefix.startsWith('cleanup() {\n'));
assert.ok(recoveryPrefix.includes('begin_recovery_deadline'));
const cleanup = cleanupMode === 'early' ? `${earlyCleanup}\ntrap release_early_host_operation_lock EXIT`
  : `${recoveryPrefix}\n  settle_deadline_watchdog_and_release_host_lock "$primary_status"\n  exit "$primary_status"\n}\ntrap cleanup EXIT`;
fs.writeFileSync(path.join(generation, 'transaction.sh'), [
  '#!/bin/bash', 'set -euo pipefail',
  'script_dir="${BASH_SOURCE[0]%/*}"',
  'source "$script_dir/staging-release-common.sh"',
  'TRANSACTION_SECONDS=60', 'RECOVERY_SECONDS=60',
  "trap 'exit 124' TERM", 'begin_transaction_deadline',
  'trap stop_early_deadline EXIT',
  // This ordinary flock is separately observed; the bug seam is the actual
  // unchanged common-shell host guard, deadline, and nested command supervisor.
  'exec 9<> "$EASYBOOST_TEST_CI141_ROOT/release.lock"', 'flock -n 9',
  'acquire_host_operation_lock staging-release',
  cleanup,
  'printf "%s\\n" "$$" > "$EASYBOOST_TEST_CI141_ROOT/shell-pid"',
  'run_bounded 60 /bin/bash "$script_dir/target.sh"',
].join('\n'));
fs.writeFileSync(path.join(generation, 'target.sh'), [
  '#!/bin/bash', 'set -euo pipefail',
  'printf "%s\\n" "$$" > "$EASYBOOST_TEST_CI141_ROOT/target-pid"',
  'if [ -e "/proc/$$/fd/9" ]; then exit 91; fi',
  'while [ ! -f "$EASYBOOST_TEST_CI141_ROOT/release-target" ]; do /usr/bin/sleep 0.02; done',
].join('\n'));
fs.writeFileSync(path.join(generation, 'run.mjs'), [
  "import { fileURLToPath } from 'node:url';",
  "import { runStagingTransaction } from './staging-transaction-supervisor.js';",
  'process.exitCode = await runStagingTransaction({',
  "  script: fileURLToPath(new URL('./transaction.sh', import.meta.url)),",
  '  transactionSeconds: 60, recoverySeconds: 60,',
  '});',
].join('\n'));
const lockedNode = [
  'import fcntl, os, sys',
  'fd = os.open(sys.argv[1], os.O_RDWR)',
  'os.dup2(fd, 8, inheritable=True)',
  'if fd != 8: os.close(fd)',
  'fcntl.flock(8, fcntl.LOCK_EX | fcntl.LOCK_NB)',
  'fd = os.open(sys.argv[2], os.O_RDONLY)',
  'os.dup2(fd, 9, inheritable=True)',
  'if fd != 9: os.close(fd)',
  'if os.environ["EASYBOOST_TEST_CI141_RUNTIME_MODE"] == "descriptor":',
  '  os.environ["EASYBOOST_STAGING_NODE_AUTHORITY"] = "easyboost-staging-node-authority-v1:9:" + str(os.getpid()) + ":" + os.environ["EASYBOOST_TEST_CI141_NODE_DIGEST"]',
  'os.execv(sys.argv[2], sys.argv[2:])',
].join('\n');

function proc(pid) {
  try {
    const bytes = fs.readFileSync(`/proc/${pid}/stat`, 'utf8');
    const fields = bytes.slice(bytes.lastIndexOf(')') + 2).trim().split(/\s+/u);
    assert.equal(Number(bytes.slice(0, bytes.indexOf(' '))), pid);
    return { pid, state: fields[0], parentPid: Number(fields[1]),
      processGroupId: Number(fields[2]), sessionId: Number(fields[3]), startTime: fields[19] };
  } catch (error) { if (error.code === 'ENOENT') return null; throw error; }
}
function matches(identity) { return proc(identity.pid)?.startTime === identity.startTime; }
function statIdentity(entry) {
  const stat = fs.lstatSync(entry, { bigint: true });
  return { dev: String(stat.dev), ino: String(stat.ino), uid: String(stat.uid),
    mode: String(stat.mode), size: String(stat.size), links: String(stat.nlink) };
}
function marker() {
  if (!fs.existsSync(hostLock)) return null;
  const bytes = fs.readFileSync(path.join(hostLock, 'owner'), 'utf8');
  const owner = /^protocol=easyboost-host-operation-v1\noperation=staging-release\nownerPid=([1-9][0-9]*)\n$/u.exec(bytes);
  assert.ok(owner, 'actual guard marker must have its exact known synthetic schema');
  return { directory: statIdentity(hostLock), marker: statIdentity(path.join(hostLock, 'owner')),
    bytesHash: createHash('sha256').update(bytes).digest('hex'), ownerPid: Number(owner[1]) };
}
async function waitFor(predicate, label, milliseconds = 15000) {
  const deadline = performance.now() + milliseconds;
  while (performance.now() < deadline && performance.now() - started < 50000) {
    const value = predicate();
    if (value) return value;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw new Error(`bounded prerequisite failed: ${label}`);
}
function readPid(name) {
  try { return Number(fs.readFileSync(path.join(root, name), 'utf8')); }
  catch (error) { if (error.code === 'ENOENT') return null; throw error; }
}
const categoryPatterns = {
  nodeDescriptorMissing: /\/proc\/[0-9]+\/fd\/9: No such file or directory/u,
  deadlineDisarmUnproven: /Staging deadline DISARM acknowledgement was not proven/u,
  deadlineRolloverUnproven: /Staging recovery deadline ROLLOVER acknowledgement was not proven/u,
  guardRetainedDisarmUnproven: /Shared host-operation guard retained because staging deadline DISARM is unproven/u,
  recoveryMarkerUnpersisted: /Recovery-required marker could not be persisted/u,
  transactionRecoveryRequired: /STAGING_TRANSACTION_RECOVERY_REQUIRED/u,
  hostOperationLocked: /HOST_OPERATION_LOCKED/u,
  descriptorAuthorityInvalid: /Staging Node descriptor authority is invalid/u,
  deadlineAcknowledgementTimeout: /staging deadline acknowledgement timed out/u,
  recoveryFinalizationBlocked: /Staging recovery and finalization blocked because their deadline watchdog is unavailable/u,
};
function classify(text) {
  return Object.entries(categoryPatterns).filter(([, pattern]) => pattern.test(text)).map(([name]) => name);
}
function contender() {
  const result = spawnSync('/bin/bash', ['--noprofile', '--norc', '-c', [
    'set -euo pipefail',
    'source "$1/staging-release-common.sh"',
    'exec 9<> "$EASYBOOST_TEST_CI141_ROOT/release.lock"',
    'flock -n 9 || exit 76',
    'acquire_host_operation_lock staging-release',
    'release_host_operation_lock',
  ].join('\n'), 'ci141-contender', generation], {
    env: environment, encoding: 'utf8', timeout: 3000,
  });
  return { status: result.status, signal: result.signal,
    errorCode: result.error?.code ?? null, categories: classify(result.stderr ?? '') };
}
function mailboxSnapshot() {
  const directory = path.join(root, 'easyboost-staging-deadline-controls');
  if (!fs.existsSync(directory)) return [];
  return fs.readdirSync(directory).filter((name) => /^[a-f0-9]{64}$/u.test(name)).map((name) => {
    const entry = path.join(directory, name);
    const result = { identity: statIdentity(entry) };
    for (const sequence of [0, 1, 2]) {
      for (const kind of ['ack', 'request']) {
        const file = path.join(entry, `${kind}-${sequence}.json`);
        if (!fs.existsSync(file)) continue;
        const data = JSON.parse(fs.readFileSync(file, 'utf8'));
        const action = ['DISARM', 'ROLLOVER'].includes(data.action) ? data.action : undefined;
        const state = ['TRANSACTION', 'RECOVERY', 'DISARMED'].includes(data.state) ? data.state : undefined;
        result[`${kind}${sequence}`] = { action, state,
          ready: fs.existsSync(`${file}.ready`), identity: statIdentity(file) };
      }
    }
    return result;
  });
}
function transactionTargetStatus() {
  const directory = path.join(root, 'easyboost-posix-session-controls');
  if (!fs.existsSync(directory)) return [];
  return fs.readdirSync(directory).filter((name) => /^[a-f0-9]{64}$/u.test(name)).flatMap((name) => {
    const entry = path.join(directory, name, 'target-status.proof');
    if (!fs.existsSync(entry)) return [];
    const data = JSON.parse(fs.readFileSync(entry, 'utf8'));
    assert.equal(data.event, 'TARGET_STATUS');
    return [{ exitCode: data.exitCode, signal: data.signal, identity: statIdentity(entry) }];
  });
}
function groupState(identity) {
  return inspectPosixSession({ processGroupId: identity.processGroupId,
    sessionId: identity.sessionId, startTime: identity.startTime }).state;
}

let transaction; let transactionIdentity; let shellIdentity; let targetIdentity;
let outerWrapperIdentity; let leafWrapperIdentity;
let exit; let stderrBytes = 0; let stderrTail = ''; let stdoutBytes = 0;
const events = [];
function event(name, extra = {}) { events.push({ name, elapsedMs: Math.round(performance.now() - started), ...extra }); }
try {
  transaction = spawn('/usr/bin/python3', ['-I', '-S', '-c', lockedNode,
    maintenanceLock, nodeCopy, path.join(generation, 'run.mjs')], {
    env: environment, stdio: ['ignore', 'pipe', 'pipe'],
  });
  transactionIdentity = proc(transaction.pid);
  transaction.stderr.on('data', (bytes) => {
    stderrBytes += bytes.length;
    stderrTail = `${stderrTail}${bytes}`.slice(-16384);
  });
  transaction.stdout.on('data', (bytes) => { stdoutBytes += bytes.length; });
  transaction.once('error', (error) => { exit = { errorCode: error.code }; });
  transaction.once('exit', (status, signal) => { exit = { status, signal }; });
  await waitFor(() => readPid('target-pid'), 'real nested target reached barrier');
  shellIdentity = proc(readPid('shell-pid'));
  targetIdentity = proc(readPid('target-pid'));
  assert.ok(shellIdentity && targetIdentity);
  outerWrapperIdentity = proc(shellIdentity.parentPid);
  leafWrapperIdentity = proc(targetIdentity.parentPid);
  for (const identity of [outerWrapperIdentity, leafWrapperIdentity]) {
    assert.ok(identity);
    assert.equal(identity.pid, identity.processGroupId);
    assert.equal(identity.pid, identity.sessionId);
  }
  const before = marker();
  assert.equal(before.ownerPid, shellIdentity.pid, 'guard owner must be the actual transaction shell');
  let ancestor = targetIdentity;
  for (let depth = 0; depth < 12 && ancestor?.pid !== transaction.pid; depth += 1) {
    ancestor = proc(ancestor.parentPid);
  }
  assert.equal(ancestor?.pid, transaction.pid, 'target must descend from the actual spawned transaction');
  assert.equal(fs.existsSync(`/proc/${targetIdentity.pid}/fd/9`), false);
  assert.equal(fs.existsSync(`/proc/${transactionIdentity.pid}/fd/9`), true);
  event('barrier', { transactionIdentity, shellIdentity, targetIdentity,
    outerWrapperIdentity, leafWrapperIdentity, before, mailbox: mailboxSnapshot() });
  assert.ok(matches(transactionIdentity));
  if (termination === 'kill') process.kill(transactionIdentity.pid, 'SIGKILL');
  else fs.writeFileSync(path.join(root, 'release-target'), 'release\n');
  await waitFor(() => exit, 'transaction exit');
  if (termination === 'kill') assert.equal(exit.signal, 'SIGKILL');
  else assert.deepEqual(exit, { status: 0, signal: null });
  event('transaction-exit', { exit, nodeDescriptorExists: fs.existsSync(`/proc/${transactionIdentity.pid}/fd/9`) });
  await waitFor(() => !matches(targetIdentity), 'exact nested target absent');
  event('target-absent');
  const retryDeadline = performance.now() + 5000;
  let afterKill;
  do {
    afterKill = contender();
    if (afterKill.status !== 75 && afterKill.status !== 76) break;
    await new Promise((resolve) => setTimeout(resolve, 50));
  } while (performance.now() < retryDeadline);
  const after = marker();
  event('after-kill', { afterKill, after,
    shellState: proc(shellIdentity.pid), shellExactOwnerLive: matches(shellIdentity),
    markerUnchanged: JSON.stringify(before) === JSON.stringify(after),
    stderrBytes, stderrCategories: classify(stderrTail), stdoutBytes, mailbox: mailboxSnapshot() });
  // Preserve the unchanged five-second checkpoint above. This distinct read-only
  // observation distinguishes a still-live cleanup owner from retained dead-owner
  // evidence, without treating extra waiting as acceptance of the original test.
  if (matches(shellIdentity)) await waitFor(() => !matches(shellIdentity), 'exact marker owner settlement', 10000);
  const settledContender = contender();
  event('owner-settled', { settledContender, after: marker(), shellState: proc(shellIdentity.pid),
    stderrBytes, stderrCategories: classify(stderrTail), mailbox: mailboxSnapshot(),
    transactionTargetStatus: transactionTargetStatus() });
  await waitFor(() => groupState(outerWrapperIdentity) === 'absent'
    && groupState(leafWrapperIdentity) === 'absent', 'both original POSIX groups absent', 10000);
  event('original-groups-absent', { outer: groupState(outerWrapperIdentity), leaf: groupState(leafWrapperIdentity),
    guardStillPresent: fs.existsSync(hostLock),
    note: 'Session absence observation does not itself authorize guard or journal reclamation.' });
  console.log(JSON.stringify({ diagnostic: 'ci141-host-lock', root, sources, events,
    runtime: process.version, runtimeMode, cleanupMode, termination, fixtureRetained: true,
    symptomReproduced: afterKill.status === 75,
    guardRetainedAfterOwnerSettlement: settledContender.status === 75,
    limitations: ['Public transaction/common-shell seam, not complete installed deploy/rollback.',
      'No app mutation or protected runtime authority: recoveryMarkerUnpersisted is fixture-specific.',
      'Original groups absent does not prove journal reconciliation or lease-reclaim authority.',
      'Diagnostic Linux Node22.23.1 is not pinned Node22.23.2 acceptance.'],
    elapsedMs: Math.round(performance.now() - started) }));
  assert.notEqual(afterKill.status, 75, 'actual common-shell host guard remains locked after transaction SIGKILL');
  assert.equal(afterKill.status, 0, 'separate release flock remains held at the unchanged five-second checkpoint');
  assert.equal(settledContender.status, 0, 'actual common-shell host guard remains locked after exact owner settlement');
} catch (error) {
  console.error(JSON.stringify({ diagnostic: 'ci141-host-lock', root, sources, events,
    outcome: 'red', runtimeMode, cleanupMode, termination, errorCode: error.code ?? null,
    message: String(error.message).replace(/[a-f0-9]{64}/gu, '[hash]').slice(0, 512),
    elapsedMs: Math.round(performance.now() - started), exit,
    stderrBytes, stderrCategories: classify(stderrTail), stdoutBytes,
    fixtureRetained: true }));
  process.exitCode = 1;
} finally {
  fs.writeFileSync(path.join(root, 'release-target'), 'release\n');
}
