// Bounded diagnostic only: modeled filesystem latency/errors, not hosted-CI cause proof.
// Run with pinned Node: this-file.mjs success|eio|ownership 100|1000.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  acquireHostOperationLock,
  openRetainedHostOperationLock,
  retainHostOperationLock,
} from '../../../scripts/host-operation-lock.js';

const [scenario = 'success', rawBudget = '100'] = process.argv.slice(2);
assert.ok(['success', 'eio', 'ownership'].includes(scenario));
const budgetMs = Number(rawBudget);
assert.ok([100, 1000].includes(budgetMs));
const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'easyboost-ci143-retention-'));
const hostLockDirectory = path.join(directory, 'host.lock');
const originalDirectory = path.join(directory, 'owned-original.lock');
const retainedFile = path.join(hostLockDirectory, 'retained');
let injected = false;
let swapped = false;
const overrides = {
  async link(source, destination) {
    if (destination === retainedFile && !injected) {
      injected = true;
      await new Promise((resolve) => { setTimeout(resolve, 150); });
      if (scenario === 'eio') {
        const error = new Error('injected retained publication failure');
        error.code = 'EIO';
        throw error;
      }
      if (scenario === 'ownership') {
        await fs.writeFile(destination, 'foreign-retained-marker\n', { flag: 'wx', mode: 0o600 });
      }
    }
    return fs.link(source, destination);
  },
  async rename(source, destination) {
    if (source === hostLockDirectory
        && destination.startsWith(`${hostLockDirectory}.completing-`) && !swapped) {
      swapped = true;
      await fs.rename(hostLockDirectory, originalDirectory);
      await fs.mkdir(hostLockDirectory, { mode: 0o700 });
      await fs.writeFile(path.join(hostLockDirectory, 'foreign'), 'foreign-directory\n', {
        flag: 'wx', mode: 0o600,
      });
    }
    return fs.rename(source, destination);
  },
};
const fileSystem = new Proxy(fs, {
  get(target, property) {
    if (Object.hasOwn(overrides, property)) return overrides[property];
    const value = Reflect.get(target, property);
    return typeof value === 'function' ? value.bind(target) : value;
  },
});
try {
  const release = await acquireHostOperationLock({
    fileSystem, lockDirectory: hostLockDirectory, operation: 'production-app-lifecycle',
  });
  const startedAt = process.hrtime.bigint();
  let failure;
  try {
    await retainHostOperationLock(release, budgetMs, {
      currentContainerId: '1'.repeat(64),
      lastProof: 'exact-app-stopped-proved',
      lastState: 'app-stopped',
      lifecycleAction: 'restart',
      newImageId: `sha256:${'a'.repeat(64)}`,
      previousContainerId: '1'.repeat(64),
      previousImageId: `sha256:${'a'.repeat(64)}`,
      reason: 'APP_MUTATION_SETTLEMENT_UNPROVEN',
    });
  } catch (error) {
    failure = error;
  }
  const cause = failure?.cause ?? failure;
  console.log(`[DEBUG-ci143-retention] ${JSON.stringify({
    scenario,
    budgetMs,
    elapsedMs: Math.round(Number(process.hrtime.bigint() - startedAt) / 1_000_000),
    failed: Boolean(failure),
    timeoutSignature: failure?.message === `Host operation lock retention timed out after ${budgetMs}ms`,
    hostOperationActionSettled: failure?.hostOperationActionSettled ?? null,
    hostOperationActionSucceeded: failure?.hostOperationActionSucceeded ?? null,
    causeClass: !failure || failure.hostOperationActionSucceeded === true ? 'none'
      : ['EIO', 'EEXIST'].includes(cause?.code) ? cause.code : 'other',
    completionRaceReached: swapped,
  })}`);
  assert.equal(injected, true);
  if (scenario === 'success') {
    const retained = await openRetainedHostOperationLock({
      expectedOperation: 'production-app-lifecycle', fileSystem, lockDirectory: hostLockDirectory,
    });
    assert.equal(retained.evidence.lastProof, 'exact-app-stopped-proved');
    if (failure) {
      console.log('[DEBUG-ci143-retention] publicReopenAfterTimeout=true; completionRaceReached=false');
      assert.equal(failure.hostOperationActionSettled, true);
      assert.equal(failure.hostOperationActionSucceeded, true);
      assert.equal(failure.cause, undefined);
      process.exitCode = 1;
    } else {
      await assert.rejects(retained.complete(), /HOST_OPERATION_LOCK_OWNERSHIP_CHANGED/u);
      assert.equal(swapped, true);
      assert.equal(await fs.readFile(path.join(hostLockDirectory, 'foreign'), 'utf8'), 'foreign-directory\n');
      assert.match(await fs.readFile(path.join(originalDirectory, 'retained'), 'utf8'), /^RETAINED$/mu);
      assert.equal((await fs.readdir(directory)).some((entry) => entry.startsWith('host.lock.completing-')), false);
      console.log('[DEBUG-ci143-retention] originalDirectoryRaceAndAllPreservationAssertions=true');
    }
  } else {
    assert.ok(failure);
    assert.equal(cause.code, scenario === 'eio' ? 'EIO' : 'EEXIST');
    if (budgetMs === 100) {
      assert.equal(failure.hostOperationActionSettled, true);
      assert.equal(failure.hostOperationActionSucceeded, false);
    }
    assert.equal(swapped, false);
    if (scenario === 'ownership') {
      assert.equal(await fs.readFile(retainedFile, 'utf8'), 'foreign-retained-marker\n');
      await assert.rejects(openRetainedHostOperationLock({
        expectedOperation: 'production-app-lifecycle', lockDirectory: hostLockDirectory,
      }), /HOST_OPERATION_LOCK_OWNERSHIP_CHANGED/u);
    }
    console.log('[DEBUG-ci143-retention] underlyingFailurePreserved=true');
  }
} finally {
  await fs.rm(directory, { recursive: true, force: true });
}
