import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import test from 'node:test';
import {
  claimPosixSessionStartup, createPosixSessionControl, proveRetainedPosixSessionDisposal,
  consumePosixSessionRecoveryProof, completePosixSessionRecovery,
  POSIX_SESSION_PROOF_PROTOCOL,
} from '../scripts/posix-session-supervisor.js';

const linux = { skip: process.platform !== 'linux' };
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const write = (file, record) => fs.writeFileSync(file, `${JSON.stringify(record)}\n`, { mode: 0o600 });
const identityProgram = `const fs=require('node:fs');const text=fs.readFileSync('/proc/self/stat','utf8');const f=text.slice(text.lastIndexOf(')')+2).trim().split(/\\s+/);console.log(JSON.stringify({processId:process.pid,processGroupId:Number(f[2]),sessionId:Number(f[3]),startTime:f[19]}));`;
function closedProcess() {
  const result = spawnSync(process.execPath, ['-e', identityProgram], { encoding: 'utf8', detached: true });
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout);
}
function snapshot(directory) {
  return fs.readdirSync(directory).sort().map(name => {
    const file = path.join(directory, name), stat = fs.lstatSync(file);
    return [name, stat.dev, stat.ino, stat.mode, stat.nlink, stat.mtimeMs, digest(fs.readFileSync(file))];
  });
}

async function fixture(run, { liveWrapper = false } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'retained-disposal-proof-'));
  let child;
  try {
    const publisher = closedProcess();
    let identity = closedProcess();
    if (liveWrapper) {
      child = spawn(process.execPath, ['-e', `${identityProgram}setInterval(()=>{},1000);`], { detached: true, stdio: ['ignore', 'pipe', 'pipe'] });
      identity = await new Promise((resolve, reject) => {
        child.once('error', reject);
        child.stdout.once('data', bytes => resolve(JSON.parse(bytes.toString())));
      });
    }
    const controlKey = `database:${root}:docker`;
    // For the adversarial live-wrapper fixture only, simulate an old absence
    // claim. The NEW proof issuer has no injected inspector and must reject it.
    const control = createPosixSessionControl({ controlKey, controlRoot: root,
      ...(liveWrapper ? { inspectSession: () => ({ state: 'absent' }) } : {}) });
    const spec = control.specification, directory = spec.controlDirectory;
    claimPosixSessionStartup(spec, { kind: 'LAUNCH', identity });
    const base = { protocol: POSIX_SESSION_PROOF_PROTOCOL, token: spec.proofToken };
    write(spec.readyPath, { ...base, event: 'READY', processGroupId: identity.processGroupId,
      sessionId: identity.sessionId, startTime: identity.startTime, targetPid: null, wrapperPid: identity.processId });
    write(spec.statusPath, { ...base, event: 'TARGET_STATUS', errorCode: null, exitCode: 0, signal: null });
    write(spec.killArmedPath, { ...base, event: 'KILL_ARMED', reason: 'target-closed' });
    control.markWrapperSpawned(); control.observeWrapperClose();
    assert.throws(() => control.dispose({ beforeRetirementValidation() { throw new Error('fixture-stop-after-claim'); } }), /fixture-stop-after-claim/);
    const claimPath = path.join(directory, 'retirement.claim');
    assert.equal(JSON.parse(fs.readFileSync(claimPath)).purpose, 'DISPOSE');
    control.request('SIGTERM'); control.request('SIGKILL');
    const options = { controlKey, controlRoot: root, recoveryScope: null,
      expectedControlSha256: digest(fs.readFileSync(spec.controlFile)),
      expectedClaimSha256: digest(fs.readFileSync(claimPath)), expectedOwnerPid: publisher.processId };
    fs.writeFileSync(path.join(root, 'unrelated-old-evidence'), 'must remain untouched', { mode: 0o600 });
    await run({ options, root, directory, spec, claimPath });
  } finally {
    if (child && child.exitCode === null) {
      const closed = new Promise(resolve => child.once('close', resolve));
      child.kill('SIGTERM'); await closed;
    }
    assert.equal(path.dirname(root), path.resolve(os.tmpdir()));
    assert.ok(path.basename(root).startsWith('retained-disposal-proof-'));
    fs.rmSync(root, { recursive: true, force: true });
  }
}

test('retained DISPOSE plus late authentic TERM/KILL yields a read-only one-use proof without adopting or retiring anything', linux, async () => {
  await fixture(async ({ options, directory, root }) => {
    const before = snapshot(directory), rootNames = fs.readdirSync(root).sort();
    const result = proveRetainedPosixSessionDisposal(options);
    assert.equal(result.state, 'absent');
    assert.equal(result.recoveryHandoff, undefined);
    assert.equal(consumePosixSessionRecoveryProof(result.recoveryProof, options), true);
    assert.equal(consumePosixSessionRecoveryProof(result.recoveryProof, options), false);
    assert.throws(() => completePosixSessionRecovery(result.recoveryProof, options), /handoff is invalid/);
    assert.deepEqual(snapshot(directory), before);
    assert.deepEqual(fs.readdirSync(root).sort(), rootNames);
    const fresh = proveRetainedPosixSessionDisposal(options);
    assert.equal(consumePosixSessionRecoveryProof(fresh.recoveryProof, options), true, 'env-only retry can reprove retained bytes without a baton');
    assert.deepEqual(snapshot(directory), before);
  });
});

test('retained disposal proof rejects modified evidence, forged/extra signals, wrong authority, and live publisher', linux, async () => {
  for (const kind of ['control-hash', 'claim-hash', 'wrong-key', 'wrong-scope', 'target', 'rewritten-baseline', 'extra-record', 'forged-signal', 'extra-signal-field', 'wrong-signal', 'malformed-signal', 'live-owner']) {
    await fixture(async ({ options, directory, spec }) => {
      if (kind === 'control-hash') options.expectedControlSha256 = '0'.repeat(64);
      if (kind === 'claim-hash') options.expectedClaimSha256 = '0'.repeat(64);
      if (kind === 'wrong-key') options.controlKey += '-other';
      if (kind === 'wrong-scope') options.recoveryScope = 'changed-original-scope';
      if (kind === 'target') { const record = JSON.parse(fs.readFileSync(spec.statusPath)); record.exitCode = 1; write(spec.statusPath, record); }
      if (kind === 'rewritten-baseline') {
        const record = JSON.parse(fs.readFileSync(spec.readyPath));
        write(spec.readyPath, Object.fromEntries(Object.entries(record).reverse()));
      }
      if (kind === 'extra-record') fs.writeFileSync(path.join(directory, 'extra.request'), 'foreign');
      if (['forged-signal', 'extra-signal-field', 'wrong-signal'].includes(kind)) {
        const record = JSON.parse(fs.readFileSync(spec.termRequestPath));
        if (kind === 'forged-signal') record.token = '0'.repeat(64);
        if (kind === 'extra-signal-field') record.extra = true;
        if (kind === 'wrong-signal') record.signal = 'SIGSTOP';
        write(spec.termRequestPath, record);
      }
      if (kind === 'live-owner') options.expectedOwnerPid = process.pid;
      if (kind === 'malformed-signal') fs.writeFileSync(spec.termRequestPath, 'private-token-fixture malformed JSON');
      const before = snapshot(directory);
      assert.throws(() => proveRetainedPosixSessionDisposal(options), error => !error.message.includes('private-token-fixture'), kind);
      assert.deepEqual(snapshot(directory), before, kind);
    });
  }
});

test('retained disposal proof checks actual Linux session absence instead of trusting an old absence claim', linux, async () => {
  await fixture(async ({ options, directory }) => {
    const before = snapshot(directory);
    assert.throws(() => proveRetainedPosixSessionDisposal(options), /POSIX_RETAINED_DISPOSAL_PROOF_INVALID/);
    assert.deepEqual(snapshot(directory), before);
  }, { liveWrapper: true });
});

test('retained disposal proof is rejected after a later file mutation and cannot be forged as a plain object', linux, async () => {
  await fixture(async ({ options, spec }) => {
    const result = proveRetainedPosixSessionDisposal(options);
    assert.equal(consumePosixSessionRecoveryProof(Object.freeze({}), options), false);
    const signal = JSON.parse(fs.readFileSync(spec.killRequestPath));
    signal.token = '0'.repeat(64); write(spec.killRequestPath, signal);
    assert.equal(consumePosixSessionRecoveryProof(result.recoveryProof, options), false);
  });
});
