// LOCAL DELIVERY DRAFT, not an owner command or installation entrypoint.
// The caller must verify the complete helper module closure and pin these paths
// before importing. This adapter supplies real fd8/proc proofs, not test doubles.
import fs from 'node:fs';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

function exactPath(value, label) {
  if (typeof value !== 'string' || !path.isAbsolute(value)
      || path.resolve(value) !== value || path.dirname(value) === value) {
    throw new Error(`${label} must be a canonical absolute path`);
  }
  return value;
}

export async function createPinnedMaintenanceAdapter({
  installRoot, helperDirectory, deadlineControlRoot, sessionControlRoot,
  continuationProfile,
}) {
  const installed = exactPath(installRoot, 'installation root');
  const helpers = exactPath(helperDirectory, 'verified helper directory');
  const roots = [exactPath(deadlineControlRoot, 'deadline root'),
    exactPath(sessionControlRoot, 'session root')];
  if (new Set(roots).size !== 2) throw new Error('control roots must be distinct');
  const identityKeys = ['dev', 'ino', 'birthtimeNs', 'uid', 'gid', 'mode'];
  const identity = (root) => {
    const stat = fs.lstatSync(root, { bigint: true });
    if (!stat.isDirectory() || stat.isSymbolicLink()) {
      throw new Error('original repair control root is not a real directory');
    }
    return Object.fromEntries(identityKeys.map((key) => [key, String(stat[key])]));
  };
  // This optional profile must come from the verified owner capsule, whose
  // original command and root identities were approved before recovery. Never
  // build it from current argv/env or recapture root identities during a retry.
  let continuation;
  let expectedIdentities;
  let originalAllocations;
  if (continuationProfile !== undefined) {
    const profile = JSON.parse(JSON.stringify(continuationProfile));
    if (!Array.isArray(profile.args) || profile.args.length !== 9
        || profile.args.some((value) => typeof value !== 'string')
        || profile.args[7] !== 'immutable-archive-v4'
        || !/^[a-f0-9]{64}$/u.test(profile.args[8])
        || profile.script !== path.join(installed, 'generations', profile.args[8], 'staging-cutover.sh')) {
      throw new Error('pinned cutover continuation command is invalid');
    }
    exactPath(profile.args[0], 'original archive');
    continuation = Object.freeze({
      script: exactPath(profile.script, 'original cutover script'),
      args: Object.freeze(profile.args),
      deadlineControlRoot: roots[0], sessionControlRoot: roots[1],
      appDirectory: exactPath(profile.appDirectory, 'original app'),
      lockDirectory: exactPath(profile.lockDirectory, 'original typed guard'),
      installRoot: installed,
    });
    expectedIdentities = ['deadline', 'session'].map((label) => {
      const expected = profile.rootIdentities?.[label];
      if (!expected || JSON.stringify(Object.keys(expected).sort())
          !== JSON.stringify([...identityKeys].sort())
          || identityKeys.some((key) => !/^(?:0|[1-9][0-9]*)$/u.test(expected[key] ?? ''))) {
        throw new Error('pinned original control-root identity is invalid');
      }
      return Object.freeze(Object.fromEntries(identityKeys.map((key) => [key, expected[key]])));
    });
    const commandKey = `${continuation.script}:${JSON.stringify(continuation.args)}`;
    originalAllocations = ['staging-deadline:', 'staging-transaction:'].map((prefix, index) =>
      path.join(roots[index], createHash('sha256').update(prefix + commandKey).digest('hex')));
  }
  const assertOriginalRoots = () => {
    if (expectedIdentities === undefined) return;
    roots.forEach((root, index) => {
      if (JSON.stringify(identity(root)) !== JSON.stringify(expectedIdentities[index])) {
        throw new Error('original cutover control-root allocation changed');
      }
    });
  };
  const maintenanceModule = await import(pathToFileURL(path.join(
    helpers, 'staging-quiescent-maintenance.js',
  )).href);
  const sessions = await import(pathToFileURL(path.join(
    helpers, 'posix-session-supervisor.js',
  )).href);
  const {
    consumeStagingQuiescentMaintenanceLock, bindStagingQuiescentMaintenanceRoot,
  } = maintenanceModule;
  const {
    readPosixSessionCommandControlRoot, recoverPosixSessionCommandControls,
    sweepPosixSessionRetainedEvidence,
  } = sessions;
  const options = (binding) => ({
    quiescentMaintenanceAuthority: binding.authority,
    reclaimRetainedEvidence: binding.reclaimRetainedEvidence,
    rotateRecoveryBatonEpoch: binding.rotateRecoveryBatonEpoch,
  });
  return function prepareMaintenance(environment, requestedRoots) {
    if (JSON.stringify(requestedRoots) !== JSON.stringify(roots)) {
      throw new Error('repair control roots differ from the pinned operation');
    }
    const sanitizedEnvironment = { ...environment };
    const consume = (candidateEnvironment) => consumeStagingQuiescentMaintenanceLock({
      environment: candidateEnvironment, expectedInstallRoot: installed,
    });
    const proof = consume(sanitizedEnvironment);
    if (proof === undefined) throw new Error('repair requires the original live maintenance lock');
    assertOriginalRoots();
    const bindings = new Map();
    for (const root of roots) {
      // Both original roots must already exist; never manufacture alternate
      // empty namespaces to make a recovery look successful.
      const stat = fs.lstatSync(root);
      if (!stat.isDirectory() || stat.isSymbolicLink()) {
        throw new Error('original repair control root is not a real directory');
      }
      bindings.set(root, bindStagingQuiescentMaintenanceRoot(proof, root));
    }
    const assertHostGuardMaintenance = () => {
      if (consume({ ...environment }) === undefined) {
        throw new Error('repair maintenance lock proof was lost');
      }
    };
    return Object.freeze({
      bindings,
      environment: sanitizedEnvironment,
      installRoot: installed,
      assertHostGuardMaintenance,
      ...(continuation === undefined ? {} : {
        assertCutoverContinuation(context) {
          assertHostGuardMaintenance();
          if (!context || Object.keys(context).length !== Object.keys(continuation).length
              || Object.keys(continuation).some((key) => key === 'args'
                ? JSON.stringify(context.args) !== JSON.stringify(continuation.args)
                : context[key] !== continuation[key])) {
            throw new Error('cutover continuation differs from the pinned original operation');
          }
          assertOriginalRoots();
          for (const allocation of originalAllocations) {
            try {
              fs.lstatSync(allocation);
              throw new Error('original cutover control allocation still requires recovery');
            } catch (error) {
              if (error.code !== 'ENOENT') throw error;
            }
          }
          assertOriginalRoots();
          assertHostGuardMaintenance();
          return true;
        },
      }),
      reclaimCommandControls(controlDirectory, association) {
        const binding = readPosixSessionCommandControlRoot(controlDirectory, association);
        if (binding === undefined) return;
        const maintenance = bindStagingQuiescentMaintenanceRoot(proof, binding.path);
        if (association?.recoveryProof !== undefined) {
          recoverPosixSessionCommandControls({
            controlRoot: binding.path, ...options(maintenance),
          });
        }
        sweepPosixSessionRetainedEvidence({
          controlRoot: binding.path, completedRetirementsOnly: true,
          ...options(maintenance),
        });
      },
    });
  };
}
