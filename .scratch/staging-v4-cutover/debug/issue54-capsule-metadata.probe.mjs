// LOCAL ONLY: generated owner-bootstrap contour over the actual old entry.
// Synthetic external Docker/curl responses are immutable fixture executables.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { buildIssue54Capsule } from './issue54-capsule-generator.mjs';
import { capturePostgresRuntimeAuthority } from '../../../scripts/staging-runtime-authority.js';

assert.equal(process.platform, 'linux');
assert.equal(process.version, 'v22.23.2');
assert.ok(process.argv.length === 2 || (process.argv.length === 3
  && ['--live-first', '--live-all-retired'].includes(process.argv[2])));
const liveFirst = process.argv.length === 3;
const allRetired = process.argv[2] === '--live-all-retired';
const hash = (bytes) => createHash('sha256').update(bytes).digest('hex');
const candidateDigest = '6545702a046146dae62fdb594cfe5c605ff3706a22f00b2df23da8447f416270';
const provenanceBytes = fs.readFileSync(new URL('../artifacts/issue54-raw-candidate-20260909.json', import.meta.url));
const provenance = JSON.parse(provenanceBytes);
assert.equal(provenance.commit, 'cdf01bdf275a31f078ff83e962f339f25f0f2fae');
assert.equal(provenance.bundleDigest, candidateDigest);
assert.equal(provenance.rawGitBlobsVerified, 18);
const shell = (value) => `'${value.replaceAll("'", "'\\''")}'`;
const fixtureSource = fs.readFileSync(new URL('./issue54-metadata-entry.probe.mjs', import.meta.url), 'utf8');
assert.equal(hash(Buffer.from(fixtureSource)), '222281ac25c4431f887eefaf34d9eda991da2da9301e153e7426ba27bb00b7f6');
let prefix = fixtureSource.slice(0, fixtureSource.indexOf("console.log('ISSUE54_STAGE old-recovery-refusal');"));
assert.ok(prefix.endsWith("\n"));
if (allRetired) {
  assert.ok(prefix.includes("process.kill(owner.pid, 'SIGKILL');"));
  prefix = prefix.replace("process.kill(owner.pid, 'SIGKILL');", [
    "const observed = fs.readFileSync('/proc/' + owner.pid + '/stat', 'utf8');",
    "const fields = observed.slice(observed.lastIndexOf(')') + 2).split(' ');",
    "if (fields[19] !== String(owner.startTime)) throw new Error('fixture owner identity changed');",
    "process.kill(owner.pid, 'SIGSTOP');",
  ].join(' '));
  prefix = prefix.replace("const interrupted = run(oldEntry, 'run', undefined, { ISSUE54_INTERRUPT_COMPOSE_SWAP: '1' });", [
    "const { spawn } = await import('node:child_process');",
    "const observerReceipt = path.join(root, 'all-retired-observer.json');",
    "const originalCommandRoot = path.join(sessionControlRoot, '.staging-command-controls.' + sha256(Buffer.from('staging-transaction:' + script + ':' + JSON.stringify(args))));",
    "const observer = spawn(privateNode, ['/repo/.scratch/staging-v4-cutover/debug/issue54-capsule-retired-observer.mjs', interruptedFlag, originalCommandRoot, observerReceipt], { stdio: 'ignore' });",
    "const interrupted = run(oldEntry, 'run', undefined, { ISSUE54_INTERRUPT_COMPOSE_SWAP: '1' });",
    "const observerStatus = observer.exitCode ?? await new Promise(resolve => observer.once('exit', resolve));",
    "assert.equal(observerStatus, 0, 'real stopped-owner all-retired observer must complete');",
    "const retiredBoundary = JSON.parse(await fs.readFile(observerReceipt, 'utf8'));",
    "assert.deepEqual(retiredBoundary.ordinary, []); assert.deepEqual(retiredBoundary.unknown, []);",
  ].join('\n'));
}
const helperRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'issue54-owner-capsule-test-'));
const fixtureEntry = path.join(helperRoot, 'prepare-real-metadata-fixture.mjs');
const initialRecovery = liveFirst ? ['const oldRefusal = undefined;'] : [
  "const oldRefusal = run(oldEntry, 'recover', originalAuthority);",
  "check(oldRefusal, 125, 'original recovery refusal');",
  "assert.match(oldRefusal.stdout, /ENOENT.*staging-transaction\\.json/u);",
];
fs.writeFileSync(fixtureEntry, prefix + [...initialRecovery,
  "console.log('ISSUE54_OWNER_FIXTURE ' + JSON.stringify({ root, installRoot, generation,",
  "  appDirectory: f.appDir, boundaryBin, commandLog: f.commandLog,",
  "  resolvedCompose: reused.approvedComposeModel(f.appDir), privateNode, privateNodeDirectory,",
  "  privateNodeDigest, deadlineControlRoot, sessionControlRoot, profile, originalAuthority,",
  "  guardBefore, appBeforeRecovery, generationBefore, privateNodeBefore,",
  "  oldRefusal: oldRefusal ? parseLine(oldRefusal.stdout, 'ISSUE54_ERROR ') : undefined,",
  `  retiredBoundary: ${allRetired ? 'retiredBoundary' : 'undefined'} }));`, '',
].join('\n'), { mode: 0o600 });
const prepared = spawnSync(process.execPath, [fixtureEntry], {
  encoding: 'utf8', timeout: 300_000, maxBuffer: 8 * 1024 * 1024,
});
assert.equal(prepared.error, undefined);
assert.equal(prepared.status, 0, `${prepared.stdout}\n${prepared.stderr}`);
const f = JSON.parse(prepared.stdout.split(/\r?\n/u).findLast((line) =>
  line.startsWith('ISSUE54_OWNER_FIXTURE ')).slice('ISSUE54_OWNER_FIXTURE '.length));
console.log(`ISSUE54_OWNER_FIXTURE_READY ${f.root}`);
const summarizeCommandRoot = () => {
  const binding = JSON.parse(fs.readFileSync(path.join(f.originalAuthority.posixSessionControlDirectory,
    'control.json'))).commandControlRoot;
  assert.equal(binding.path, path.join(f.sessionControlRoot,
    `.staging-command-controls.${path.basename(f.originalAuthority.posixSessionControlDirectory)}`));
  const knownSlots = new Set(Array.from({ length: 1024 }, (_, index) =>
    `.easyboost-staging-quarantine-slot.${hash(Buffer.from(`easyboost-staging-quarantine-slot-v1\0${index}`))}.tombstone`));
  const names = fs.readdirSync(binding.path).sort();
  assert.ok(names.length <= 1024);
  const slots = names.filter((name) => knownSlots.has(name));
  return { binding, total: names.length, recognizedSlots: slots.length,
    slotShapes: [...new Set(slots.map((name) => fs.readdirSync(path.join(binding.path, name)).sort().join(',')))],
    ordinary: names.filter((name) => /^[a-f0-9]{64}$/u.test(name)),
    unknown: names.filter((name) => !knownSlots.has(name) && !/^[a-f0-9]{64}$/u.test(name)),
    originalAuthorityFields: Object.keys(f.originalAuthority).sort() };
};
const pinDirectory = (file) => {
  const stat = fs.lstatSync(file, { bigint: true });
  return { path: file, ...Object.fromEntries(['dev', 'ino', 'uid', 'gid', 'mode']
    .map((key) => [key, String(stat[key])])) };
};
const pinFile = (file) => ({ ...pinDirectory(file), nlink: String(fs.lstatSync(file).nlink),
  bytes: fs.statSync(file).size, sha256: hash(fs.readFileSync(file)) });
const app = { Id: 'a'.repeat(64), Image: `sha256:${'1'.repeat(64)}`,
  Config: { Labels: { 'com.docker.compose.project': 'easyboost-staging',
    'com.docker.compose.service': 'app', 'com.docker.compose.oneoff': 'False' } },
  State: { Running: true, Health: { Status: 'healthy' } }, Mounts: [] };
const pg = { Id: 'b'.repeat(64), Image: `sha256:${'3'.repeat(64)}`,
  Config: { Labels: { 'com.docker.compose.project': 'easyboost-staging',
    'com.docker.compose.service': 'postgres', 'com.docker.compose.oneoff': 'False' } },
  State: { Running: true, Health: { Status: 'healthy' } },
  Mounts: [{ Type: 'volume', Name: 'easyboost-staging_postgres-data',
    Source: '/var/lib/docker/volumes/easyboost-staging_postgres-data/_data',
    Destination: '/var/lib/postgresql/data', Driver: 'local', Mode: 'z', Propagation: '', RW: true }] };
const volume = { Name: 'easyboost-staging_postgres-data', Driver: 'local', Scope: 'local',
  Mountpoint: pg.Mounts[0].Source, Labels: { 'com.docker.compose.project': 'easyboost-staging',
    'com.docker.compose.volume': 'postgres-data' }, Options: null };
const fixtureEnvironment = [
  '#!/bin/bash', 'set -euo pipefail',
  `export COMMAND_LOG=${shell(f.commandLog)}`,
  `export CANDIDATE_RELEASE_SHA=${shell(f.profile.args[1])}`,
  `export FAKE_RESOLVED_COMPOSE_JSON=${shell(JSON.stringify(f.resolvedCompose))}`,
  'export FAKE_COMMANDS_INITIALIZED=1',
  `source ${shell(path.join(f.boundaryBin, 'commands.sh'))}`,
];
const stopAfterRecovery = path.join(f.root, 'stop-after-recovery.once');
fs.writeFileSync(path.join(f.boundaryBin, 'docker'), [...fixtureEnvironment,
  `if [ -f ${shell(stopAfterRecovery)} ] && [ ! -e ${shell(f.originalAuthority.deadlineControlDirectory)} ] && [ ! -e ${shell(f.originalAuthority.posixSessionControlDirectory)} ]; then`,
  `  /usr/bin/rm -- ${shell(stopAfterRecovery)}`,
  '  kill -KILL "$PPID"; exit 0',
  'fi',
  'if [ "${1:-}" = inspect ] && [[ "${3:-}" == *\'"Config":{"Labels"\'* ]]; then',
  '  if [ "${@: -1}" = ' + shell(app.Id) + ' ]; then printf \'%s\\n\' ' + shell(JSON.stringify(app)) + ';',
  '  elif [ "${@: -1}" = ' + shell(pg.Id) + ' ]; then printf \'%s\\n\' ' + shell(JSON.stringify(pg)) + '; else exit 1; fi',
  'else docker "$@"; fi', '',
].join('\n'));
fs.writeFileSync(path.join(f.boundaryBin, 'curl'), [...fixtureEnvironment,
  'if [[ " $* " == *" --write-out "* ]]; then printf 200; else curl "$@"; fi', '',
].join('\n'));
for (const name of ['docker', 'curl']) fs.chmodSync(path.join(f.boundaryBin, name), 0o555);
const capsuleRoot = path.join(f.root, 'owner-delivery', 'capsule');
fs.mkdirSync(path.dirname(capsuleRoot), { mode: 0o700 });
const receipt = { installRoot: f.installRoot, deadlineControlRoot: f.deadlineControlRoot,
  sessionControlRoot: f.sessionControlRoot, continuationProfile: f.profile,
  unchangedMetadataSha256: {
    journal: hash(fs.readFileSync(path.join(f.appDirectory, '.staging-recovery-required'))),
    typedOwner: hash(fs.readFileSync(path.join(f.profile.lockDirectory, 'owner.json'))),
    maintenance: hash(fs.readFileSync(path.join(f.installRoot, 'maintenance.lock'))),
  } };
const directories = new Set([f.installRoot, path.join(f.installRoot, 'generations'), f.generation,
  path.join(f.installRoot, 'node-authorities'), f.privateNodeDirectory, f.appDirectory,
  path.join(f.appDirectory, 'backups'), path.join(f.appDirectory, 'rollbacks'),
  path.join(f.appDirectory, 'rollbacks', 'releases'), path.dirname(f.profile.args[0])]);
const commandDirectories = [f.boundaryBin, '/usr/local/sbin', '/usr/local/bin', '/usr/sbin', '/usr/bin', '/sbin', '/bin']
  .filter((directory) => fs.existsSync(directory));
for (const directory of commandDirectories) directories.add(fs.realpathSync(directory));
for (const entry of [...directories]) {
  let directory = path.dirname(entry);
  while (true) { directories.add(directory); if (directory === '/') break; directory = path.dirname(directory); }
}
const approval = { protocol: 'easyboost-issue54-capsule-approval-v1', capsuleRoot,
  installRoot: f.installRoot, oldBundleDigest: f.profile.args[8],
  commandPath: commandDirectories.join(':'),
  directories: [...directories].sort().map(pinDirectory),
  current: pinFile(path.join(f.installRoot, 'current')),
  maintenance: pinFile(path.join(f.installRoot, 'maintenance.lock')),
  node: pinFile(f.privateNode), nodeManifest: pinFile(path.join(f.privateNodeDirectory, 'node-authority.json')),
  journal: pinFile(path.join(f.appDirectory, '.staging-recovery-required')),
  initialOwner: pinFile(path.join(f.profile.lockDirectory, 'owner.json')),
  protectedFiles: [path.join(f.appDirectory, '.env.staging'), path.join(f.appDirectory, '.staging-release.lock'),
    f.profile.args[0]].map(pinFile),
  tools: { docker: pinFile(path.join(f.boundaryBin, 'docker')), curl: pinFile(path.join(f.boundaryBin, 'curl')),
    bash: pinFile(fs.realpathSync('/bin/bash')) },
  ...(liveFirst ? {} : { recoveryAuthority: f.oldRefusal.authority }),
  runtime: { app: { containerId: app.Id, imageId: app.Image },
    postgres: capturePostgresRuntimeAuthority({ inspection: pg, volumeInspection: volume,
      expectedContainerId: pg.Id, expectedImageId: pg.Image }),
    readinessUrls: ['http://127.0.0.1:3001/health/ready', 'https://staging.useboost.ru/health/ready'] } };
const profilePath = path.join(f.root, 'owner-original-profile.json');
const approvalPath = path.join(f.root, 'owner-approval.json');
fs.writeFileSync(profilePath, JSON.stringify(receipt), { mode: 0o444, flag: 'wx' });
fs.writeFileSync(approvalPath, JSON.stringify(approval), { mode: 0o444, flag: 'wx' });
const snapshot = (directory) => {
  const records = [];
  const visit = (file) => {
    const stat = fs.lstatSync(file, { bigint: true });
    records.push([path.relative(directory, file), ...['dev', 'ino', 'mode', 'nlink', 'size', 'mtimeNs', 'ctimeNs']
      .map((key) => String(stat[key])), stat.isFile() ? hash(fs.readFileSync(file)) : null]);
    if (stat.isDirectory()) for (const name of fs.readdirSync(file).sort()) visit(path.join(file, name));
  };
  visit(directory);
  return records;
};
const badBin = path.join(f.root, 'unapproved-first-path');
fs.mkdirSync(badBin, { mode: 0o700 });
fs.writeFileSync(path.join(badBin, 'docker'), '#!/bin/bash\nexit 0\n', { mode: 0o555 });
const badRoot = path.join(f.root, 'owner-delivery', 'bad-path-capsule');
const badApproval = { ...approval, capsuleRoot: badRoot, commandPath: `${badBin}:${approval.commandPath}`,
  directories: [...approval.directories, pinDirectory(badBin)] };
const badApprovalPath = path.join(f.root, 'bad-path-approval.json');
fs.writeFileSync(badApprovalPath, JSON.stringify(badApproval), { mode: 0o444, flag: 'wx' });
await buildIssue54Capsule({ sourceDirectory: '/candidate/scripts',
  expectedBundleDigest: candidateDigest,
  profilePath, expectedProfileSha256: hash(fs.readFileSync(profilePath)),
  approvalPath: badApprovalPath, expectedApprovalSha256: hash(fs.readFileSync(badApprovalPath)),
  outputDirectory: badRoot, capsuleRoot: badRoot });
const rootsBeforeRejection = [f.deadlineControlRoot, f.sessionControlRoot].map(snapshot);
const rejectedPath = spawnSync('/usr/bin/python3', ['-I', '-S', '-B', path.join(badRoot, 'bootstrap.py')],
  { encoding: 'utf8', timeout: 30_000, maxBuffer: 4 * 1024 * 1024 });
assert.equal(rejectedPath.error, undefined);
assert.equal(rejectedPath.status, 125, `${rejectedPath.stdout}\n${rejectedPath.stderr}`);
assert.match(rejectedPath.stderr, /execution/u, 'wrong PATH must be rejected at the execution-pin boundary');
assert.match(rejectedPath.stderr, /docker first PATH executable differs from approval/u);
assert.deepEqual([f.deadlineControlRoot, f.sessionControlRoot].map(snapshot), rootsBeforeRejection,
  'execution-pin refusal must not bind or change original control roots');
const buildVariant = async (name, recoveryAuthority) => {
  const variantRoot = path.join(f.root, 'owner-delivery', name);
  const variantApprovalPath = path.join(f.root, `${name}-approval.json`);
  fs.writeFileSync(variantApprovalPath, JSON.stringify({ ...approval, capsuleRoot: variantRoot,
    recoveryAuthority }), { mode: 0o444, flag: 'wx' });
  await buildIssue54Capsule({ sourceDirectory: '/candidate/scripts', expectedBundleDigest: candidateDigest,
    profilePath, expectedProfileSha256: hash(fs.readFileSync(profilePath)),
    approvalPath: variantApprovalPath, expectedApprovalSha256: hash(fs.readFileSync(variantApprovalPath)),
    outputDirectory: variantRoot, capsuleRoot: variantRoot });
  return variantRoot;
};
const invokeCapsule = (variantRoot) => spawnSync('/usr/bin/python3',
  ['-I', '-S', '-B', path.join(variantRoot, 'bootstrap.py')],
  { encoding: 'utf8', timeout: 45_000, maxBuffer: 8 * 1024 * 1024 });
if (!liveFirst) {
const wrongHandoff = structuredClone(f.oldRefusal.authority);
assert.ok(wrongHandoff.posixSessionRecoveryHandoff);
wrongHandoff.posixSessionRecoveryHandoff.retirementOwner = '0'.repeat(64);
for (const [label, withheld] of [['deadline-absent', f.originalAuthority.deadlineControlDirectory],
  ['session-absent', f.originalAuthority.posixSessionControlDirectory]]) {
  const variantRoot = await buildVariant(label, wrongHandoff);
  // Withhold only a known genuine local fixture allocation, outside both roots.
  const held = path.join(f.root, `${label}-withheld-original`);
  fs.renameSync(withheld, held);
  const present = label === 'deadline-absent'
    ? f.originalAuthority.posixSessionControlDirectory : f.originalAuthority.deadlineControlDirectory;
  const presentBefore = snapshot(present);
  try {
    const rejected = invokeCapsule(variantRoot);
    assert.equal(rejected.error, undefined);
    assert.equal(rejected.status, 125, `${rejected.stdout}\n${rejected.stderr}`);
    assert.match(rejected.stdout, /ISSUE54_CAPSULE_RECOVERY_INPUT approved-handoff/u);
    assert.doesNotMatch(rejected.stdout, /ISSUE54_CAPSULE_RECOVERED|ISSUE54_CAPSULE_COMPLETE/u);
    assert.match(rejected.stderr, /"phase":"recover"/u);
    assert.match(rejected.stderr, label === 'deadline-absent'
      ? /POSIX session recovery baton origin is invalid/u : /ENOENT/u);
    assert.deepEqual(snapshot(present), presentBefore, 'bad supplied handoff must not mutate retained source');
    assert.equal(fs.existsSync(withheld), false);
    console.log(`ISSUE54_OWNER_ONE_ORIGINAL_PRESENT_REFUSED ${label}`);
  } finally { fs.renameSync(held, withheld); }
}
}
const built = await buildIssue54Capsule({ sourceDirectory: '/candidate/scripts',
  expectedBundleDigest: candidateDigest,
  profilePath, expectedProfileSha256: hash(fs.readFileSync(profilePath)),
  approvalPath, expectedApprovalSha256: hash(fs.readFileSync(approvalPath)),
  outputDirectory: capsuleRoot, capsuleRoot });
const capsuleBefore = snapshot(capsuleRoot);
const appBeforeCapsule = snapshot(f.appDirectory);
const guardBeforeCapsule = snapshot(f.profile.lockDirectory);
const originalGenerationBefore = snapshot(f.generation);
const privateNodeBefore = snapshot(f.privateNodeDirectory);
assert.equal(fs.existsSync(f.originalAuthority.deadlineControlDirectory), true);
assert.equal(fs.existsSync(f.originalAuthority.posixSessionControlDirectory), true);
assert.equal(Object.hasOwn(JSON.parse(fs.readFileSync(path.join(capsuleRoot, 'approval.json'))),
  'recoveryAuthority'), !liveFirst);
if (liveFirst) {
  console.log('ISSUE54_OWNER_FIRST_UNCLAIMED_CONTROLS_WITHOUT_AUTHORITY');
  console.log(`ISSUE54_LIVE_FIRST_BEFORE ${JSON.stringify(summarizeCommandRoot())}`);
  if (allRetired) {
    const before = summarizeCommandRoot();
    assert.deepEqual(before.ordinary, []);
    assert.deepEqual(before.unknown, []);
    assert.equal(before.total, before.recognizedSlots);
    assert.ok(before.total > 0);
    console.log(`ISSUE54_LIVE_MATCHING_ALL_RETIRED ${JSON.stringify(f.retiredBoundary)}`);
  }
}
fs.writeFileSync(stopAfterRecovery, 'local external boundary: stop after real recovery\n', { mode: 0o600, flag: 'wx' });
const stopped = spawnSync('/usr/bin/python3', ['-I', '-S', '-B', path.join(capsuleRoot, 'bootstrap.py')],
  { encoding: 'utf8', timeout: 45_000, maxBuffer: 8 * 1024 * 1024 });
assert.equal(stopped.error, undefined);
if (liveFirst && stopped.signal !== 'SIGKILL') {
  console.log(`ISSUE54_LIVE_FIRST_REFUSAL_SOURCE ${JSON.stringify(summarizeCommandRoot())}`);
}
assert.equal(stopped.signal, 'SIGKILL', `${stopped.stdout}\n${stopped.stderr}`);
assert.match(stopped.stdout, liveFirst ? /ISSUE54_CAPSULE_RECOVERY_INPUT real-default/u
  : /ISSUE54_CAPSULE_RECOVERY_INPUT approved-handoff/u);
assert.match(stopped.stdout, /ISSUE54_CAPSULE_RECOVERED original-controls-retired/u);
assert.equal(fs.existsSync(f.originalAuthority.deadlineControlDirectory), false);
assert.equal(fs.existsSync(f.originalAuthority.posixSessionControlDirectory), false);
assert.deepEqual(snapshot(capsuleRoot), capsuleBefore);
assert.deepEqual(snapshot(f.appDirectory), appBeforeCapsule);
assert.deepEqual(snapshot(f.profile.lockDirectory), guardBeforeCapsule);
for (const [label, invalid] of [['malformed-absent', {}], ['foreign-absent', {
  protocol: 'easyboost-staging-transaction-recovery-v1',
  deadlineControlDirectory: path.join(f.root, 'foreign-original-control'),
  posixSessionControlDirectory: f.originalAuthority.posixSessionControlDirectory,
}]]) {
  const variantRoot = await buildVariant(label, invalid);
  const rootsBefore = [f.deadlineControlRoot, f.sessionControlRoot].map(snapshot);
  const rejected = invokeCapsule(variantRoot);
  assert.equal(rejected.error, undefined);
  assert.equal(rejected.status, 125, `${rejected.stdout}\n${rejected.stderr}`);
  assert.doesNotMatch(rejected.stdout, /ISSUE54_CAPSULE_RECOVERY_INPUT|ISSUE54_CAPSULE_RECOVERED/u);
  assert.match(rejected.stderr, label === 'malformed-absent'
    ? /recovery authority/u : /belongs to another original transaction/u);
  assert.deepEqual([f.deadlineControlRoot, f.sessionControlRoot].map(snapshot), rootsBefore,
    'invalid immutable authority must refuse before root binding even when both originals are absent');
  console.log(`ISSUE54_OWNER_INVALID_ABSENT_AUTHORITY_REFUSED ${label}`);
}
assert.deepEqual(snapshot(capsuleRoot), capsuleBefore, 'the positive capsule must remain byte-and-allocation identical');
console.log('ISSUE54_OWNER_SAME_CAPSULE_RECOVERY_BEFORE_RUN_RESTART');
const completed = spawnSync('/usr/bin/python3', ['-I', '-S', '-B', path.join(capsuleRoot, 'bootstrap.py')],
  { env: { NODE_OPTIONS: '--eval=throw new Error("hostile inherited environment")',
    STAGING_APP_DIR: '/untrusted', EASYBOOST_HOST_OPERATION_LOCK_DIR: '/untrusted', PATH: '/untrusted' },
  encoding: 'utf8', timeout: 360_000, maxBuffer: 8 * 1024 * 1024 });
assert.equal(completed.error, undefined);
console.log(completed.stdout);
console.log(completed.stderr);
assert.equal(completed.status, 0, `${completed.stdout}\n${completed.stderr}`);
assert.match(completed.stdout, /ISSUE54_CAPSULE_COMPLETE/u);
assert.match(completed.stdout, /ISSUE54_CAPSULE_RECOVERY_INPUT real-default/u);
assert.equal(fs.existsSync(f.originalAuthority.deadlineControlDirectory), false);
assert.equal(fs.existsSync(f.originalAuthority.posixSessionControlDirectory), false);
assert.equal(fs.existsSync(f.profile.lockDirectory), false);
assert.equal(fs.existsSync(path.join(f.appDirectory, '.staging-recovery-required')), false);
assert.equal(fs.readFileSync(path.join(f.installRoot, 'current'), 'utf8'), `${f.profile.args[8]}\n`);
assert.equal(hash(fs.readFileSync(path.join(capsuleRoot, 'profile.json'))), built.originalProfileSha256);
assert.deepEqual(snapshot(capsuleRoot), capsuleBefore);
assert.deepEqual(snapshot(f.generation), originalGenerationBefore);
assert.deepEqual(snapshot(f.privateNodeDirectory), privateNodeBefore);
console.log(JSON.stringify({ outcome: 'GENERATED_CAPSULE_ACTUAL_OLD_METADATA_ENTRY_COMPLETE',
  variant: allRetired ? 'live-all-retired-no-handoff'
    : liveFirst ? 'live-first-no-handoff' : 'claimed-controls-reviewed-handoff',
  built, candidateProvenance: { commit: provenance.commit, bundleDigest: candidateDigest,
    receiptSha256: hash(provenanceBytes), rawGitBlobsVerified: provenance.rawGitBlobsVerified },
  ...(liveFirst ? {} : { originalRefusal: f.oldRefusal.messages }), status: completed.status,
  limitations: ['Docker/curl synthetic external executables; no live containers/network',
    'canonical generated fixture bridge and SIGKILL interruption, not live SSH cause',
    'raw LF cdf01bdf CI150 candidate export, not yet accepted for owner use'] }));
