import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  orphanProductionPreflightRecoveryScope, recoverOrphanedProductionPreflightGuard,
} from '../scripts/host-operation-lock.js';
import {
  createPosixSessionControl, recoverPosixSessionControl, resumePosixSessionRecoveryHandoff,
} from '../scripts/posix-session-supervisor.js';
import { createHash } from 'node:crypto';

const linux = { skip: process.platform !== 'linux' };
const original = 'a'.repeat(64), patched = 'b'.repeat(64);
const container = (digit) => ({ id: digit.repeat(64), image: `sha256:${digit.repeat(64)}`,
  running: true, health: 'healthy', startedAt: '2026-09-19T00:00:00.000Z',
  mountsSha256: 'c'.repeat(64), unrelatedEnvironmentSha256: 'd'.repeat(64) });
const snapshot = () => ({ bootId: '11111111-1111-4111-8111-111111111111', unitId: 'publication.service',
  invocationId: 'e'.repeat(32), execStartSha256: 'f'.repeat(64), mainPid: 0, controlPid: 0,
  activeState: 'failed', subState: 'failed', unitResult: 'exit-code', execMainCode: 'exited', execMainStatus: 1,
  controlGroup: '/system.slice/publication.service', cgroupEmpty: true,
  app: container('1'), postgres: container('2'), composeSha256: '3'.repeat(64),
  schemaSha256: '4'.repeat(64), environmentSha256: patched });

async function fixture(run, { legacyScope = false } = {}) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'preflight-orphan-test-'));
  const guard = path.join(root, 'host.lock');
  const workingDirectory = path.join(root, 'work');
  const controlRoot = path.join(root, 'children');
  await fs.mkdir(workingDirectory); await fs.mkdir(controlRoot, { mode: 0o700 });
  const moduleUrl = new URL('../scripts/host-operation-lock.js', import.meta.url).href;
  const child = spawnSync(process.execPath, ['--input-type=module', '-e',
    `const {acquireHostOperationLock}=await import(${JSON.stringify(moduleUrl)}); await acquireHostOperationLock({lockDirectory:${JSON.stringify(guard)},operation:'production-app-lifecycle'}); console.log(process.pid);`], { encoding: 'utf8' });
  assert.equal(child.status, 0, child.stderr);
  const expectedOwnerPid = Number(child.stdout.trim());
  const expectedPreflight = { ...snapshot(), execMainPid: expectedOwnerPid };
  const identity = async (file) => { const stat = await fs.lstat(file, { bigint: true }); return { dev: String(stat.dev), ino: String(stat.ino) }; };
  const base = { lockDirectory: guard, expectedOwnerPid, workingDirectory,
    expectedDirectoryIdentity: await identity(guard), expectedOwnerIdentity: await identity(path.join(guard, 'owner')),
    expectedOwnerMarker: await fs.readFile(path.join(guard, 'owner'), 'utf8'),
    originalEnvironmentSha256: original, patchedEnvironmentSha256: patched,
    expectedPreflight,
  };
  const controlKey = `database:${workingDirectory}:docker`;
  const scope = legacyScope ? null : orphanProductionPreflightRecoveryScope({ ...base, controlKey, controlRoot });
  if (legacyScope) createPosixSessionControl({ controlKey, controlRoot });
  const recovered = recoverPosixSessionControl({ controlKey, controlRoot, recoveryScope: scope,
    permitIncompleteRetirement: true, retire: false });
  if (legacyScope) {
    base.expectedChildRecoveryScope = null;
    const directory = path.join(controlRoot, createHash('sha256').update(controlKey).digest('hex'));
    base.expectedChildControlSha256 = createHash('sha256').update(await fs.readFile(path.join(directory, 'control.json'))).digest('hex');
    base.expectedChildRetirementSha256 = createHash('sha256').update(await fs.readFile(path.join(directory, 'retirement.claim'))).digest('hex');
  }
  let state = structuredClone(expectedPreflight), restores = 0;
  const options = { ...base,
    childRecovery: { controlKey, controlRoot, recoveryScope: scope,
      recoveryProof: recovered.recoveryProof, recoveryHandoff: recovered.recoveryHandoff },
    inspectPreflight: async () => structuredClone(state),
    restoreConfiguration: async () => { restores++; state.environmentSha256 = original; },
  };
  try { await run({ options, root, guard, recovered, state, restores: () => restores }); }
  finally { await fs.rm(root, { recursive: true, force: true }); }
}

test('orphan preflight typed bridge restores known config and atomically finalizes exact settled guard', linux, async () => {
  await fixture(async ({ options, guard, restores }) => {
    assert.deepEqual(await recoverOrphanedProductionPreflightGuard(options), {
      status: 'preflight_recovered', configurationRestored: true, applicationUnchanged: true,
    });
    assert.equal(restores(), 1);
    await assert.rejects(fs.access(guard), { code: 'ENOENT' });
  });
});

test('orphan bridge rejects wrong PID, live owner, changed inode, foreign contents and non-authentic child proofs', linux, async () => {
  for (const kind of ['wrong-pid', 'live-owner', 'foreign-inode', 'extra-entry', 'wrong-proof', 'no-proof']) {
    await fixture(async ({ options, guard, restores }) => {
      if (kind === 'wrong-pid') options.expectedOwnerPid++;
      if (kind === 'live-owner') {
        options.expectedOwnerPid = process.pid;
        options.expectedPreflight.execMainPid = process.pid;
        options.expectedOwnerMarker = `protocol=easyboost-host-operation-v1\noperation=production-app-lifecycle\nownerPid=${process.pid}\n`;
        options.childRecovery.recoveryScope = orphanProductionPreflightRecoveryScope({ ...options, ...options.childRecovery });
      }
      if (kind === 'foreign-inode') {
        options.expectedDirectoryIdentity.ino = String(BigInt(options.expectedDirectoryIdentity.ino) + 1n);
        options.childRecovery.recoveryScope = orphanProductionPreflightRecoveryScope({ ...options, ...options.childRecovery });
      }
      if (kind === 'extra-entry') await fs.writeFile(path.join(guard, 'unknown'), 'foreign');
      if (kind === 'wrong-proof') options.childRecovery.recoveryProof = Object.freeze({});
      if (kind === 'no-proof') delete options.childRecovery.recoveryProof;
      await assert.rejects(recoverOrphanedProductionPreflightGuard(options));
      assert.equal(restores(), 0, kind);
      await fs.access(guard);
    });
  }
});

test('orphan bridge rejects boolean preflight and any changed live publication authority before restore', linux, async () => {
  for (const change of [
    (state) => { state.invocationId = '0'.repeat(32); },
    (state) => { state.bootId = '22222222-2222-4222-8222-222222222222'; },
    (state) => { state.cgroupEmpty = false; },
    (state) => { state.app.startedAt = '2026-09-20T12:00:00Z'; },
    (state) => { state.postgres.mountsSha256 = '0'.repeat(64); },
    (state) => { state.schemaSha256 = '0'.repeat(64); },
  ]) await fixture(async ({ options, state, restores, guard }) => {
    change(state);
    await assert.rejects(recoverOrphanedProductionPreflightGuard(options), /STATE_CHANGED/u);
    assert.equal(restores(), 0); await fs.access(guard);
  });
  await fixture(async ({ options, restores }) => {
    options.inspectPreflight = async () => true;
    await assert.rejects(recoverOrphanedProductionPreflightGuard(options), /STATE_CHANGED/u);
    assert.equal(restores(), 0);
  });
});

test('failed config restoration preserves guard and durable proof handoff for a verified retry', linux, async () => {
  await fixture(async ({ options, guard, state, recovered }) => {
    options.restoreConfiguration = async () => { throw new Error('restore-failed'); };
    await assert.rejects(recoverOrphanedProductionPreflightGuard(options), (error) => {
      assert.equal(error.message, 'restore-failed');
      assert.deepEqual(error.recoveryHandoff, recovered.recoveryHandoff);
      return true;
    });
    await fs.access(guard);
    const resumed = resumePosixSessionRecoveryHandoff(recovered.recoveryHandoff);
    options.childRecovery.recoveryProof = resumed.recoveryProof;
    options.childRecovery.recoveryHandoff = resumed.recoveryHandoff;
    options.restoreConfiguration = async () => { state.environmentSha256 = original; };
    assert.equal((await recoverOrphanedProductionPreflightGuard(options)).status, 'preflight_recovered');
  });
});

test('approved legacy null-scope proof additionally requires unchanged exact child generation hashes', linux, async () => {
  await fixture(async ({ options, guard }) => {
    assert.equal((await recoverOrphanedProductionPreflightGuard(options)).status, 'preflight_recovered');
    await assert.rejects(fs.access(guard), { code: 'ENOENT' });
  }, { legacyScope: true });
  await fixture(async ({ options, guard, restores }) => {
    options.expectedChildRetirementSha256 = '0'.repeat(64);
    await assert.rejects(recoverOrphanedProductionPreflightGuard(options), /CHILD_GENERATION_INVALID/u);
    assert.equal(restores(), 0); await fs.access(guard);
  }, { legacyScope: true });
});
