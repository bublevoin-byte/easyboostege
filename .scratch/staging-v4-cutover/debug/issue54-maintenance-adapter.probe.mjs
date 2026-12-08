// LOCAL Linux proof for the delivery draft's real maintenance boundary.
// This is not a live recovery command and does not establish capsule readiness.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  stagingQuiescentMaintenanceEnvironmentValue,
  stagingQuiescentMaintenanceLockBytes,
} from '../../../scripts/staging-quiescent-maintenance.js';

assert.equal(process.platform, 'linux');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'issue54-adapter-'));
const installed = path.join(root, 'installed');
const wrongInstalled = path.join(root, 'foreign-installed');
const roots = [path.join(root, 'deadline'), path.join(root, 'session')];
for (const directory of [installed, wrongInstalled, ...roots]) {
  fs.mkdirSync(directory, { mode: 0o700 });
}
const lock = path.join(installed, 'maintenance.lock');
const bytes = stagingQuiescentMaintenanceLockBytes(installed);
fs.writeFileSync(lock, bytes, { mode: 0o600 });
fs.writeFileSync(path.join(wrongInstalled, 'maintenance.lock'),
  stagingQuiescentMaintenanceLockBytes(wrongInstalled), { mode: 0o600 });
const adapterUrl = new URL('./issue54-maintenance-adapter.mjs', import.meta.url).href;
const originalArgs = [path.join(root, 'archive.tar.gz'), ...['a', 'b', 'c'].map((v) => v.repeat(64)),
  '700', '644', '664', 'immutable-archive-v4', 'd'.repeat(64)];
const directoryIdentity = (directory) => {
  const stat = fs.lstatSync(directory, { bigint: true });
  return Object.fromEntries(['dev', 'ino', 'birthtimeNs', 'uid', 'gid', 'mode']
    .map((key) => [key, String(stat[key])]));
};
const profile = {
  script: path.join(installed, 'generations', originalArgs[8], 'staging-cutover.sh'),
  args: originalArgs, appDirectory: path.join(root, 'app'),
  lockDirectory: path.join(root, 'typed-guard'),
  rootIdentities: { deadline: directoryIdentity(roots[0]), session: directoryIdentity(roots[1]) },
};
const originalSession = path.join(roots[1], createHash('sha256')
  .update(`staging-transaction:${profile.script}:${JSON.stringify(originalArgs)}`).digest('hex'));
const runner = path.join(root, 'probe.mjs');
fs.writeFileSync(runner, [
  "import assert from 'node:assert/strict';",
  `import { createPinnedMaintenanceAdapter } from ${JSON.stringify(adapterUrl)};`,
  "import fs from 'node:fs';",
  `const mode = process.argv[2]; const roots = ${JSON.stringify(roots)};`,
  `const profile = ${JSON.stringify(profile)};`,
  'const adapter = await createPinnedMaintenanceAdapter({',
  `  installRoot: mode === 'wrong-install-root' ? ${JSON.stringify(wrongInstalled)} : ${JSON.stringify(installed)},`,
  `  helperDirectory: ${JSON.stringify(path.resolve('scripts'))},`,
  '  deadlineControlRoot: roots[0], sessionControlRoot: roots[1],',
  "  ...(mode.startsWith('continuation-') ? { continuationProfile: profile } : {}),",
  '});',
  "if (mode === 'missing-authority') delete process.env.EASYBOOST_STAGING_QUIESCENT_MAINTENANCE;",
  "const requested = mode === 'wrong-control-roots' ? [roots[1], roots[0]] : roots;",
  "if (mode.startsWith('continuation-')) {",
  '  const maintenance = adapter(process.env, roots);',
  '  const context = { script: profile.script, args: [...profile.args],',
  '    appDirectory: profile.appDirectory, lockDirectory: profile.lockDirectory,',
  `    installRoot: ${JSON.stringify(installed)}, deadlineControlRoot: roots[0], sessionControlRoot: roots[1] };`,
  "  if (mode === 'continuation-changed-archive') context.args[0] += '.different';",
  "  if (mode === 'continuation-changed-roots') context.sessionControlRoot += '-different';",
  "  if (mode === 'continuation-unretired-source') {",
  `    fs.mkdirSync(${JSON.stringify(originalSession)}, { mode: 0o700 });`,
  '  }',
  "  if (mode === 'continuation-rebound-root') {",
  "    fs.renameSync(roots[1], roots[1] + '.saved'); fs.mkdirSync(roots[1], { mode: 0o700 });",
  '  }',
  "  if (mode === 'continuation-accepted') {",
  '    assert.equal(maintenance.assertCutoverContinuation(context), true);',
  '  } else {',
  '    assert.throws(() => maintenance.assertCutoverContinuation(context),',
  '      /continuation differs|allocation changed|requires recovery/iu);',
  '  }',
  "  console.log('CHECKED_' + mode);",
  "} else if (mode === 'accepted') {",
  '  const maintenance = adapter(process.env, requested);',
  '  assert.equal(maintenance.bindings.size, 2);',
  `  assert.equal(maintenance.installRoot, ${JSON.stringify(installed)});`,
  '  assert.equal(maintenance.environment.EASYBOOST_STAGING_QUIESCENT_MAINTENANCE, undefined);',
  '  maintenance.assertHostGuardMaintenance();',
  "  console.log('REAL_FD8_MAINTENANCE_ACCEPTED');",
  '} else {',
  '  assert.throws(() => adapter(process.env, requested),',
  '    /maintenance|control roots differ/iu);',
  "  console.log('REFUSED_' + mode);",
  '}',
].join('\n'));
const python = [
  'import fcntl, os, sys',
  'fd = os.open(sys.argv[1], os.O_RDWR)',
  'os.dup2(fd, 8, inheritable=True)',
  'if fd != 8: os.close(fd)',
  "if sys.argv[4] != 'no-flock': fcntl.flock(8, fcntl.LOCK_EX | fcntl.LOCK_NB)",
  'os.execv(sys.argv[2], sys.argv[2:])',
].join('\n');
try {
  for (const mode of ['accepted', 'no-flock', 'missing-authority',
    'wrong-install-root', 'wrong-control-roots', 'continuation-accepted',
    'continuation-changed-archive', 'continuation-changed-roots',
    'continuation-unretired-source', 'continuation-rebound-root']) {
    const result = spawnSync('/usr/bin/python3', [
      '-I', '-S', '-c', python, lock, process.execPath, runner, mode,
    ], { encoding: 'utf8', timeout: 5_000, env: {
      PATH: '/usr/local/bin:/usr/bin:/bin',
      EASYBOOST_STAGING_QUIESCENT_MAINTENANCE:
        stagingQuiescentMaintenanceEnvironmentValue(bytes),
    } });
    assert.equal(result.error, undefined);
    assert.equal(result.signal, null);
    assert.equal(result.status, 0, `${mode}: ${result.stdout}\n${result.stderr}`);
    console.log(result.stdout.trim());
    if (mode === 'continuation-unretired-source') fs.rmdirSync(originalSession);
  }
  assert.deepEqual(fs.readFileSync(lock), bytes);
  console.log('DELIVERY_ADAPTER_PROBE_10_PASS; no controller or deployment invoked');
} finally {
  assert.ok(root.startsWith(path.join(os.tmpdir(), 'issue54-adapter-')));
  fs.rmSync(root, { recursive: true });
}
