// LOCAL ONLY: genuine accepted metadata entry and supervision; Docker/curl are
// explicit synthetic external boundaries. No Docker socket/network/live server.
// Run with /repo and accepted raw Git export /accepted both mounted readonly.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const source = '/accepted';
const acceptedDigest = 'd7ee8602e081474ac8a61f0f125a6dd92b4147fdf7c5941b384280bdd96a0752';
const sha256 = (bytes) => crypto.createHash('sha256').update(bytes).digest('hex');
assert.equal(process.platform, 'linux');
assert.equal(process.version, 'v22.23.2');
const { captureHelperBundle, installStagingHelperBundle, verifyInstalledHelperGeneration,
  stagingQuiescentMaintenanceEnvironmentValue, stagingQuiescentMaintenanceLockBytes,
} = await import(pathToFileURL(path.join(source, 'scripts/staging-helper-bundle.js')).href);
const { createReleaseArchive } = await import(pathToFileURL(path.join(
  source, 'scripts/staging-release-archive.js',
)).href);
const accepted = captureHelperBundle({ sourceDirectory: path.join(source, 'scripts') });
assert.equal(accepted.bundleDigest, acceptedDigest);

// Reuse existing canonical release/app fixture construction, not its test runner
// or BASH_ENV overrides. The fixed hash makes this diagnostic extraction explicit.
const fixtureSource = await fs.readFile('/repo/test/staging-deploy.test.js', 'utf8');
const fixtureSha256 = sha256(Buffer.from(fixtureSource));
assert.equal(fixtureSha256, '855c67c3484ead47694021d2f0a92536b8565f7d43fca4d110a89b9f5927b2de');
const constants = fixtureSource.slice(fixtureSource.indexOf('const PREVIOUS_IMAGE_ID'),
  fixtureSource.indexOf('\nfunction posixPath'));
const model = fixtureSource.slice(fixtureSource.indexOf('function posixPath'),
  fixtureSource.indexOf('\nfunction runBash'));
const fixtureFunctions = fixtureSource.slice(fixtureSource.indexOf('async function createRelease('),
  fixtureSource.indexOf('\nasync function removeFixture('));
const reused = new Function('fs', 'os', 'path', 'crypto', 'createReleaseArchive',
  `${constants}\n${model}\n${fixtureFunctions}\nreturn { createFixture, approvedComposeModel };`)(
  fs, os, path, crypto, createReleaseArchive,
);
const f = await reused.createFixture();
const root = f.root;
console.log(`ISSUE54_METADATA_ROOT ${root}`);
const installRoot = path.join(root, 'installed-helpers');
const generation = path.join(installRoot, 'generations', acceptedDigest);
const script = path.join(generation, 'staging-cutover.sh');
const capsule = path.join(root, 'out-of-tree-capsule');
const lockDirectory = path.join(root, 'host-operation.lock');
const deadlineControlRoot = path.join(root, 'easyboost-staging-deadline-controls');
const sessionControlRoot = path.join(root, 'easyboost-posix-session-controls');
const installed = await installStagingHelperBundle({ sourceDirectory: path.join(source, 'scripts'),
  appRoot: f.appDir, installRoot, linkRoot: path.join(root, 'installed-links'), allowedPrefix: root });
assert.equal(installed.bundleDigest, acceptedDigest);
await verifyInstalledHelperGeneration({ generationDirectory: generation, expectedDigest: acceptedDigest });
const lockBytes = stagingQuiescentMaintenanceLockBytes(installRoot);
const maintenanceLock = path.join(installRoot, 'maintenance.lock');
assert.deepEqual(await fs.readFile(maintenanceLock), lockBytes);
const nodeDigests = await fs.readdir(path.join(installRoot, 'node-authorities'));
assert.equal(nodeDigests.length, 1);
const privateNodeDigest = nodeDigests[0];
const privateNodeDirectory = path.join(installRoot, 'node-authorities', privateNodeDigest);
const privateNode = path.join(privateNodeDirectory, 'node');
const privateNodeManifest = JSON.parse(await fs.readFile(path.join(privateNodeDirectory,
  'node-authority.json'), 'utf8'));
assert.equal(privateNodeManifest.digest, privateNodeDigest);
assert.equal(sha256(await fs.readFile(privateNode)), privateNodeDigest);
assert.equal((await fs.stat(privateNode)).mode & 0o777, 0o555);

// Same legacy setup as the real cutover test: bridge tree except approved old
// Compose, old marker and modes; missing immutable release store is intentional.
const releaseStore = path.join(f.appDir, 'rollbacks', 'releases');
await fs.rm(releaseStore, { recursive: true });
const legacyMarker = 'c'.repeat(64);
const legacyCompose = 'name: easyboost-staging\nservices:\n  app:\n    build: .\n';
await fs.writeFile(path.join(f.appDir, '.release-sha256'), `${legacyMarker}\n`);
await fs.writeFile(path.join(f.appDir, 'compose.staging.yml'), legacyCompose);
await fs.chmod(path.join(f.appDir, '.release-sha256'), 0o644);
await fs.chmod(path.join(f.appDir, 'compose.staging.yml'), 0o664);
const args = [f.previous.archive, f.previous.sha, legacyMarker, sha256(legacyCompose),
  '700', '644', '664', 'immutable-archive-v4', acceptedDigest];
const options = { script, args, transactionSeconds: 1800, recoverySeconds: 600,
  deadlineControlRoot, sessionControlRoot };

// Only the Docker/curl executables are reused. No BASH_ENV, function exports,
// fake flock, fake timeout, fake Node, or internal helper injection is supplied.
const boundaryBin = path.join(root, 'external-boundaries');
await fs.mkdir(boundaryBin, { mode: 0o700 });
await fs.copyFile(f.bashEnv, path.join(boundaryBin, 'commands.sh'));
for (const command of ['docker', 'curl']) {
  await fs.copyFile(path.join(path.dirname(f.bashEnv), command), path.join(boundaryBin, command));
  await fs.chmod(path.join(boundaryBin, command), 0o755);
}
const environment = { PATH: `${boundaryBin}:${process.env.PATH}`, TMPDIR: root,
  STAGING_APP_DIR: f.appDir, EASYBOOST_HOST_OPERATION_LOCK_DIR: lockDirectory,
  EASYBOOST_STAGING_QUIESCENT_MAINTENANCE: stagingQuiescentMaintenanceEnvironmentValue(lockBytes),
  COMMAND_LOG: f.commandLog, CANDIDATE_RELEASE_SHA: f.previous.sha,
  FAKE_RESOLVED_COMPOSE_JSON: JSON.stringify(reused.approvedComposeModel(f.appDir)),
};
const initializeBoundary = spawnSync('/bin/bash', ['--noprofile', '--norc', '-c',
  'source "$1"', 'initialize-external-fixture', path.join(boundaryBin, 'commands.sh')],
{ env: environment, encoding: 'utf8' });
assert.equal(initializeBoundary.status, 0, initializeBoundary.stderr);
environment.FAKE_COMMANDS_INITIALIZED = '1';

// Real mv publishes Compose, then this local failure injector kills only the
// journal's positively identified owner shell. Abrupt termination bypasses EXIT
// cleanup/DISARM, giving actual retained controls instead of manufacturing them.
const interruptedFlag = path.join(root, 'compose-swapped-interruption');
const interruptionEntry = path.join(boundaryBin, 'interrupt-owner.mjs');
await fs.writeFile(interruptionEntry, [
  "import fs from 'node:fs';",
  "const owner = JSON.parse(fs.readFileSync(process.env.EASYBOOST_HOST_OPERATION_LOCK_DIR + '/owner.json')).owner;",
  `if (fs.existsSync(${JSON.stringify(interruptedFlag)})) throw new Error('interruption must occur only once');`,
  `fs.writeFileSync(${JSON.stringify(interruptedFlag)}, JSON.stringify(owner), { mode: 0o600, flag: 'wx' });`,
  "process.kill(owner.pid, 'SIGKILL');", '',
].join('\n'), { mode: 0o444 });
await fs.writeFile(path.join(boundaryBin, 'mv'), [
  '#!/bin/bash', 'set -euo pipefail', '/usr/bin/mv "$@"',
  'if [ "${ISSUE54_INTERRUPT_COMPOSE_SWAP:-0}" = 1 ] && [ "${@: -1}" = "$STAGING_APP_DIR/compose.staging.yml" ]; then',
  `  ${JSON.stringify(privateNode)} ${JSON.stringify(interruptionEntry)}`,
  'fi', '',
].join('\n'), { mode: 0o755 });

const LOCKED_NODE = [
  'import fcntl, hashlib, os, stat, sys',
  'fd = os.open(sys.argv[1], os.O_RDWR | os.O_NOFOLLOW)',
  'os.dup2(fd, 8, inheritable=True)', 'if fd != 8: os.close(fd)',
  'fcntl.flock(8, fcntl.LOCK_EX | fcntl.LOCK_NB)',
  'fd = os.open(sys.argv[2], os.O_RDONLY | os.O_NOFOLLOW)',
  'os.dup2(fd, 9, inheritable=True)', 'if fd != 9: os.close(fd)',
  'before = os.fstat(9)',
  'assert stat.S_ISREG(before.st_mode) and stat.S_IMODE(before.st_mode) == 0o555 and before.st_nlink == 1 and before.st_uid == os.getuid()',
  'digest = hashlib.sha256()',
  'while True:',
  ' chunk = os.read(9, 1024 * 1024)',
  ' if not chunk: break',
  ' digest.update(chunk)',
  'assert digest.hexdigest() == sys.argv[3] and os.fstat(9) == before',
  'os.lseek(9, 0, os.SEEK_SET)',
  "os.environ['EASYBOOST_STAGING_NODE_AUTHORITY'] = 'easyboost-staging-node-authority-v1:9:' + str(os.getpid()) + ':' + sys.argv[3]",
  "os.execv('/proc/self/fd/9', [sys.argv[2]] + sys.argv[4:])",
].join('\n');
const run = (entry, action, authority, extra = {}) => spawnSync('/usr/bin/python3',
  ['-I', '-S', '-c', LOCKED_NODE, maintenanceLock, privateNode, privateNodeDigest, entry, action,
    ...(authority === undefined ? [] : [JSON.stringify(authority)])],
  { env: { ...environment, ...extra }, encoding: 'utf8', timeout: 240_000, maxBuffer: 4 * 1024 * 1024 });
const catchCode = [
  '} catch (error) {',
  '  const messages = []; for (let cause = error; cause; cause = cause.cause) messages.push(cause.message);',
  "  console.log('ISSUE54_ERROR ' + JSON.stringify({ messages, authority: error.recoveryAuthority }));",
  '  process.exitCode = error.exitCode ?? 125;', '}', '',
].join('\n');
const oldEntry = path.join(root, 'old-entry.mjs');
await fs.writeFile(oldEntry, [
  `import { runStagingTransaction, recoverStagingTransaction } from ${JSON.stringify(pathToFileURL(path.join(generation, 'staging-transaction-supervisor.js')).href)};`,
  `const options = ${JSON.stringify(options)};`,
  'try {',
  "  if (process.argv[2] === 'recover') recoverStagingTransaction({ ...options, recoveryAuthority: JSON.parse(process.argv[3]) });",
  '  else process.exitCode = await runStagingTransaction({ ...options,',
  "    reportRecoveryRequired(authority) { console.log('ISSUE54_RECOVERY ' + JSON.stringify(authority)); },",
  '  });', catchCode,
].join('\n'));
const parseLine = (output, prefix) => JSON.parse(output.split(/\r?\n/u)
  .findLast((line) => line.startsWith(prefix)).slice(prefix.length));
const check = (result, expected, label) => {
  assert.equal(result.error, undefined, `${label}: ${result.error}`);
  assert.equal(result.status, expected, `${label}:\n${result.stdout}\n${result.stderr}`);
};
const identity = (entry) => {
  const stat = fsSync.lstatSync(entry, { bigint: true });
  return Object.fromEntries(['dev', 'ino', 'birthtimeNs', 'uid', 'gid', 'mode']
    .map((key) => [key, String(stat[key])]));
};
const snapshot = (directory) => {
  const records = [];
  const visit = (entry) => {
    const stat = fsSync.lstatSync(entry, { bigint: true });
    assert.ok(stat.isDirectory() || stat.isFile());
    records.push({ path: path.relative(directory, entry),
      identity: ['dev', 'ino', 'mode', 'uid', 'gid', 'nlink', 'size', 'mtimeNs', 'ctimeNs']
        .map((key) => String(stat[key])),
      sha256: stat.isFile() ? sha256(fsSync.readFileSync(entry)) : null });
    if (stat.isDirectory()) for (const name of fsSync.readdirSync(entry).sort()) visit(path.join(entry, name));
  };
  visit(directory);
  return records;
};
const generationBefore = snapshot(generation);
const privateNodeBefore = snapshot(privateNodeDirectory);
console.log('ISSUE54_STAGE actual-old-entry-interruption');
const interrupted = run(oldEntry, 'run', undefined, { ISSUE54_INTERRUPT_COMPOSE_SWAP: '1' });
check(interrupted, 125, 'actual old metadata entry interrupted');
console.log(interrupted.stdout);
console.log(interrupted.stderr);
const originalAuthority = parseLine(interrupted.stdout, 'ISSUE54_RECOVERY ');
assert.equal(await fs.readFile(path.join(f.appDir, 'compose.staging.yml'), 'utf8'),
  await fs.readFile(path.join(f.previous.directory, 'compose.staging.yml'), 'utf8'));
assert.equal(await fs.readFile(path.join(f.appDir, '.release-sha256'), 'utf8'), `${legacyMarker}\n`);
const retainedArchive = path.join(releaseStore, `release-${f.previous.sha}.tar.gz`);
assert.equal(fsSync.existsSync(retainedArchive), false);
assert.equal(fsSync.existsSync(`${retainedArchive}.sha256`), false);
const journal = await fs.readFile(path.join(f.appDir, '.staging-recovery-required'), 'utf8');
assert.match(journal, /^protocol=easyboost-staging-cutover-v1\n/u);
const owner = JSON.parse(await fs.readFile(path.join(lockDirectory, 'owner.json'), 'utf8')).owner;
assert.equal(fsSync.existsSync(`/proc/${owner.pid}`), false);
assert.equal((await fs.readFile(path.join(originalAuthority.posixSessionControlDirectory,
  'staging-host-guard.json'))).length, 0);
const guardBefore = snapshot(lockDirectory);
const appBeforeRecovery = snapshot(f.appDir);
const profile = { script, args, appDirectory: f.appDir, lockDirectory,
  rootIdentities: { deadline: identity(deadlineControlRoot), session: identity(sessionControlRoot) } };
const profileFile = path.join(root, 'pinned-original-profile.json');
await fs.writeFile(profileFile, JSON.stringify(profile), { mode: 0o444, flag: 'wx' });
console.log('ISSUE54_STAGE old-recovery-refusal');
const oldRefusal = run(oldEntry, 'recover', originalAuthority);
check(oldRefusal, 125, 'old recovery refuses typed guard');
const refusal = parseLine(oldRefusal.stdout, 'ISSUE54_ERROR ');
assert.match(refusal.messages.join('\n'), /ENOENT.*host-operation\.lock\/staging-transaction\.json/u);
assert.ok(refusal.authority);
assert.equal(fsSync.existsSync(originalAuthority.posixSessionControlDirectory), true);
assert.equal(fsSync.existsSync(originalAuthority.deadlineControlDirectory), true);
assert.deepEqual(snapshot(f.appDir), appBeforeRecovery);
assert.deepEqual(snapshot(lockDirectory), guardBefore);

await fs.mkdir(capsule, { mode: 0o700 });
const capsuleFiles = ['posix-session-supervisor.js', 'staging-command-supervisor.js',
  'staging-deadline-control.js', 'staging-quiescent-maintenance.js',
  'staging-transaction-supervisor.js', 'staging-cutover-host-lock.js',
  'staging-runtime-authority.js', 'staging-release-archive.js'];
for (const name of capsuleFiles) await fs.copyFile(`/repo/scripts/${name}`, path.join(capsule, name));
await fs.copyFile('/repo/.scratch/staging-v4-cutover/debug/issue54-maintenance-adapter.mjs',
  path.join(capsule, 'maintenance-adapter.mjs'));
await fs.writeFile(path.join(capsule, 'package.json'), '{"type":"module"}\n');
const capsuleEntry = path.join(capsule, 'entry.mjs');
await fs.writeFile(capsuleEntry, [
  "import fs from 'node:fs';",
  "import { runStagingTransaction, recoverStagingTransaction } from './staging-transaction-supervisor.js';",
  "import { createPinnedMaintenanceAdapter } from './maintenance-adapter.mjs';",
  `import { verifyInstalledHelperGeneration } from ${JSON.stringify(pathToFileURL(path.join(generation, 'staging-helper-bundle.js')).href)};`,
  'try {',
  `  await verifyInstalledHelperGeneration({ generationDirectory: ${JSON.stringify(generation)}, expectedDigest: ${JSON.stringify(acceptedDigest)} });`,
  `  const prepareMaintenance = await createPinnedMaintenanceAdapter({ installRoot: ${JSON.stringify(installRoot)}, helperDirectory: ${JSON.stringify(capsule)},`,
  `    deadlineControlRoot: ${JSON.stringify(deadlineControlRoot)}, sessionControlRoot: ${JSON.stringify(sessionControlRoot)},`,
  `    continuationProfile: JSON.parse(fs.readFileSync(${JSON.stringify(profileFile)}, 'utf8')) });`,
  `  const options = { ...${JSON.stringify(options)}, prepareMaintenance };`,
  "  if (process.argv[2] !== 'run') recoverStagingTransaction({ ...options,",
  '    ...(process.argv[3] === undefined ? {} : { recoveryAuthority: JSON.parse(process.argv[3]) }) });',
  "  if (process.argv[2] !== 'recover') process.exitCode = await runStagingTransaction({ ...options,",
  "    reportRecoveryRequired(authority) { console.log('ISSUE54_RECOVERY ' + JSON.stringify(authority)); },",
  '  });', catchCode,
].join('\n'));
assert.ok(!capsule.startsWith(`${installRoot}/`));
console.log('ISSUE54_STAGE out-of-tree-recovery');
const recovered = run(capsuleEntry, 'recover', refusal.authority);
check(recovered, 0, 'repaired capsule recovery');
assert.equal(fsSync.existsSync(originalAuthority.posixSessionControlDirectory), false);
assert.equal(fsSync.existsSync(originalAuthority.deadlineControlDirectory), false);
assert.deepEqual(snapshot(f.appDir), appBeforeRecovery);
assert.deepEqual(snapshot(lockDirectory), guardBefore);
assert.deepEqual(snapshot(generation), generationBefore);
assert.deepEqual(snapshot(privateNodeDirectory), privateNodeBefore);
console.log('ISSUE54_STAGE new-process-recover-and-exact-old-entry-resume');
const resumed = run(capsuleEntry, 'recover-run');
check(resumed, 0, 'repaired capsule resumes exact old metadata entry');
console.log(resumed.stdout);
console.log(resumed.stderr);
assert.match(resumed.stdout, new RegExp(`staging_cutover_sha256=${f.previous.sha}`, 'u'));
assert.equal(await fs.readFile(path.join(f.appDir, '.release-sha256'), 'utf8'), `${f.previous.sha}\n`);
assert.deepEqual(await fs.readFile(retainedArchive), await fs.readFile(f.previous.archive));
assert.equal(await fs.readFile(`${retainedArchive}.sha256`, 'utf8'), `${f.previous.sha}\n`);
assert.equal(fsSync.existsSync(path.join(f.appDir, '.staging-recovery-required')), false);
assert.equal(fsSync.existsSync(lockDirectory), false);
assert.equal(fsSync.existsSync(originalAuthority.posixSessionControlDirectory), false);
assert.equal(fsSync.existsSync(originalAuthority.deadlineControlDirectory), false);
assert.deepEqual(snapshot(generation), generationBefore);
assert.deepEqual(snapshot(privateNodeDirectory), privateNodeBefore);
await verifyInstalledHelperGeneration({ generationDirectory: generation, expectedDigest: acceptedDigest });
assert.equal(captureHelperBundle({ sourceDirectory: path.join(source, 'scripts') }).bundleDigest, acceptedDigest);
assert.equal(await fs.readFile(path.join(f.appDir, '.env.staging'), 'utf8'), 'APP_PORT=3001\nSECRET=preserved\n');
assert.equal(await fs.readFile(path.join(f.appDir, 'backups', 'keep.dump'), 'utf8'), 'backup\n');
const commandLog = await fs.readFile(f.commandLog, 'utf8');
assert.doesNotMatch(commandLog, /docker\|(?:build|image tag|image rm|compose .* (?:up|down)|volume rm)/u);
console.log(JSON.stringify({ outcome: 'ACCEPTED_D7_ACTUAL_METADATA_ENTRY_RED_TO_CAPSULE_GREEN',
  acceptedDigest, fixtureSha256, oldScriptSha256: sha256(await fs.readFile(script)),
  privateNode: { digest: privateNodeDigest, bytes: privateNodeManifest.bytes,
    authority: 'genuine old installer private Node, nofollow fd9, current-PID authority, single Python exec' },
  interruption: 'real mv then SIGKILL of actual typed owner; Compose bridge, marker old, pair 0:0',
  oldRecovery: { exitCode: oldRefusal.status, messages: refusal.messages },
  newRecovery: recovered.status, newProcessExactOldEntryResume: resumed.status,
  preserved: ['all old installed generation bytes and inode metadata', 'full original manifest',
    'typed guard and journal during recovery', 'original script path and all nine arguments'],
  final: ['bridge release pair verified', 'bridge marker committed', 'journal and typed guard retired',
    'original outer controls absent', 'no synthetic Docker mutation commands'],
  limitations: ['Docker/curl responses synthetic; no real containers, PostgreSQL, network or live server',
    'abrupt local SIGKILL boundary is not reproduction of live SSH/SIGPIPE cause',
    'fixture bridge archive is canonical generated local content, not live bridge bytes',
    'genuine local old installer used, but transaction bootstrap is diagnostic Python rather than live owner launcher'],
}));
