// Bounded diagnostic only. It runs finite real commands through the public API.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import process from 'node:process';
import { runSupervisedCommand, readLinuxProcessStartTime } from '../../../scripts/staging-command-supervisor.js';
import { createPosixSessionControl } from '../../../scripts/posix-session-supervisor.js';

const iterations = Number(process.argv[2] ?? '1');
const mode = process.argv[3] ?? 'simple';
assert.ok(Number.isSafeInteger(iterations) && iterations >= 1 && iterations <= 1_100);
assert.equal(process.platform, 'linux');
assert.ok(['simple', 'fd9', 'raw', 'chain'].includes(mode));
if (mode === 'fd9') {
  const shell = [
    'exec 9<"$EASYBOOST_TEST_NODE"',
    'export EASYBOOST_STAGING_NODE_AUTHORITY="easyboost-staging-node-authority-v1:9:$$:$EASYBOOST_TEST_DIGEST"',
    'exec "/proc/$$/fd/9" "$EASYBOOST_TEST_SCRIPT" "$EASYBOOST_TEST_ITERATIONS" raw',
  ].join('\n');
  const result = spawnSync('/bin/bash', ['--noprofile', '--norc', '-c', shell], {
    env: {
      ...process.env,
      EASYBOOST_TEST_NODE: process.execPath,
      EASYBOOST_TEST_DIGEST: createHash('sha256').update(await fs.readFile(process.execPath)).digest('hex'),
      EASYBOOST_TEST_SCRIPT: process.argv[1],
      EASYBOOST_TEST_ITERATIONS: String(iterations),
    },
    stdio: 'inherit', timeout: 55_000,
  });
  process.exit(result.status ?? 1);
}
const root = mode === 'chain' ? process.env.EASYBOOST_TEST_CONTROL_ROOT
  : await fs.mkdtemp(path.join(os.tmpdir(), 'easyboost-ci139-disposal-'));
if (mode === 'raw') process.env.EASYBOOST_TEST_CONTROL_ROOT = root;
const parentStartTime = readLinuxProcessStartTime(process.pid);
const started = performance.now();
let allSessionsAbsent = true;
function proofState(control) {
  try { return control?.proofState().state ?? 'not-created'; }
  catch { return 'unknown'; }
}
function diagnostic(error, location = 'error', depth = 0) {
  if (!error || depth > 5) return;
  console.error(JSON.stringify({
    location, name: error.name, message: String(error.message).replace(/[0-9a-f]{64}/gu, '[redacted]').slice(0, 512),
    code: typeof error.code === 'string' ? error.code : undefined,
  }));
  diagnostic(error.cause, `${location}.cause`, depth + 1);
  for (const [index, nested] of (error.errors ?? []).entries()) {
    diagnostic(nested, `${location}.errors[${index}]`, depth + 1);
  }
}
try {
  for (let index = 0; index < iterations; index += 1) {
    let control;
    try {
      allSessionsAbsent = false;
      control = createPosixSessionControl({ controlKey: `finite-repeated-command:${mode}`, controlRoot: root });
      const status = await runSupervisedCommand({
        command: process.execPath, args: mode === 'raw'
          ? [process.argv[1], '1', 'chain'] : ['-e', 'process.exit(0)'],
        timeoutMs: 5_000, parentPid: process.pid, parentStartTime,
        posixSessionControl: control,
      });
      assert.equal(status, 0);
      assert.equal(control.proofState().state, 'absent');
      allSessionsAbsent = true;
      if (mode !== 'chain' && (index === 0 || (index + 1) % 100 === 0 || index + 1 === iterations)) {
        console.log(JSON.stringify({ iteration: index + 1, status, proof: 'absent', rootEntries: (await fs.readdir(root)).length, elapsedMs: Math.round(performance.now() - started) }));
      }
    } catch (error) {
      const proof = proofState(control);
      allSessionsAbsent = proof === 'absent';
      console.error(JSON.stringify({ iteration: index + 1, proof, rootEntries: (await fs.readdir(root)).length, elapsedMs: Math.round(performance.now() - started) }));
      diagnostic(error);
      process.exitCode = 1;
      break;
    }
  }
} finally {
  // Only this private diagnostic root is disposable; unproven sessions are
  // left for destruction of the isolated container and its private tmpfs.
  if (mode === 'simple' && allSessionsAbsent) await fs.rm(root, { recursive: true, force: true });
}
