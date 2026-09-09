// Public generated-bootstrap regression cases; only local fixture state changes.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import { buildIssue55Capsule } from './issue55-capsule-generator.mjs';

const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const pin = file => {
  const stat = fs.lstatSync(file, { bigint: true });
  return { path: file, ...Object.fromEntries(['dev', 'ino', 'uid', 'gid', 'mode', 'nlink'].map(key => [key, String(stat[key])])),
    bytes: Number(stat.size), sha256: hash(fs.readFileSync(file)) };
};
const tree = root => {
  const visit = file => {
    const stat = fs.lstatSync(file, { bigint: true });
    return [[file, ...['dev', 'ino', 'mode', 'nlink', 'size', 'mtimeNs', 'ctimeNs'].map(key => String(stat[key])),
      stat.isFile() ? hash(fs.readFileSync(file)) : null],
    ...(stat.isDirectory() ? fs.readdirSync(file).sort().flatMap(name => visit(path.join(file, name))) : [])];
  };
  return visit(root);
};
export async function runPostRebootProbe({ f, receipt, approval, profilePath, approvalPath, candidateDigest,
  work, bootFile, priorBootId, currentBootId, invoke }) {
  const initial = JSON.parse(fs.readFileSync(approval.initialOwner.path));
  const stateDirectory = path.join(path.dirname(f.profile.lockDirectory), `.post-reboot-cutover-${initial.binding.nonce}`);
  const base = { protocol: 'easyboost-post-reboot-cutover-v1', previousBootId: priorBootId, currentBootId,
    originalProfileSha256: hash(fs.readFileSync(profilePath)), originalApprovalSha256: hash(fs.readFileSync(approvalPath)),
    stateDirectory, persistentArchive: pin(path.join(f.appDirectory, 'backups', `.staging-cutover-${initial.binding.nonce}.release.tar.gz`)) };
  const build = async (name, changes = {}) => {
    const capsuleRoot = path.join(work, name);
    const transitionPath = path.join(work, `${name}.json`);
    fs.writeFileSync(transitionPath, JSON.stringify({ ...base, ...changes, capsuleRoot }), { mode: 0o444, flag: 'wx' });
    const result = await buildIssue55Capsule({ sourceDirectory: '/candidate/scripts', expectedBundleDigest: candidateDigest,
      profilePath, expectedProfileSha256: base.originalProfileSha256, approvalPath, expectedApprovalSha256: base.originalApprovalSha256,
      transitionPath, expectedTransitionSha256: hash(fs.readFileSync(transitionPath)), outputDirectory: capsuleRoot, capsuleRoot });
    return { capsuleRoot, result };
  };
  const originalApp = tree(f.appDirectory), originalGuard = tree(f.profile.lockDirectory);
  for (const [name, changes, expected] of [
    ['same-boot', { currentBootId: priorBootId }, /boot-transition/u],
    ['wrong-boot', { currentBootId: randomUUID() }, /expected different kernel boot/u],
    ['wrong-prior-boot', { previousBootId: randomUUID() }, /persistent transition differs/u],
    ['wrong-archive-path', { persistentArchive: { ...base.persistentArchive, path: `${base.persistentArchive.path}.other` } }, /persistent transition differs/u],
    ['wrong-archive-bytes', { persistentArchive: { ...base.persistentArchive, bytes: base.persistentArchive.bytes + 1 } }, /unsafe pinned file/u],
  ]) {
    const { capsuleRoot } = await build(name, changes);
    const refused = invoke(capsuleRoot);
    assert.equal(refused.error, undefined); assert.equal(refused.status, 125, `${refused.stdout}\n${refused.stderr}`);
    assert.match(refused.stderr, expected);
    assert.equal(fs.existsSync(stateDirectory), false);
    assert.deepEqual(tree(f.appDirectory), originalApp); assert.deepEqual(tree(f.profile.lockDirectory), originalGuard);
    console.log(`ISSUE55_REFUSED ${name}`);
  }
  const { capsuleRoot, result } = await build('positive');
  const unexpectedArguments = invoke(capsuleRoot, ['/tmp/changed-original-command']);
  assert.equal(unexpectedArguments.status, 125); assert.match(unexpectedArguments.stderr, /zero runtime arguments/u);
  const frozenProfilePath = path.join(capsuleRoot, 'profile.json');
  const frozenProfileBytes = fs.readFileSync(frozenProfilePath);
  const changedCommand = JSON.parse(frozenProfileBytes);
  changedCommand.continuationProfile.args[0] += '.changed';
  fs.writeFileSync(frozenProfilePath, JSON.stringify(changedCommand));
  const commandRefusal = invoke(capsuleRoot);
  assert.equal(commandRefusal.status, 125); assert.match(commandRefusal.stderr, /file size mismatch|file SHA256 mismatch/u);
  fs.writeFileSync(frozenProfilePath, frozenProfileBytes);
  console.log('ISSUE55_REFUSED extra-arguments changed-frozen-command');
  const holder = spawn('/usr/bin/python3', ['-I', '-S', '-c',
    'import fcntl,os,sys\nf=os.open(sys.argv[1],os.O_RDONLY|os.O_NOFOLLOW)\nfcntl.flock(f,fcntl.LOCK_EX|fcntl.LOCK_NB)\nprint("LIVE_MAINTENANCE",flush=True)\nsys.stdin.read()\n',
    approval.maintenance.path], { stdio: ['pipe', 'pipe', 'pipe'] });
  await new Promise((resolve, reject) => {
    holder.once('error', reject);
    holder.stdout.once('data', bytes => bytes.toString().includes('LIVE_MAINTENANCE') ? resolve() : reject(new Error('lease fixture did not start')));
    holder.once('exit', code => reject(new Error(`lease fixture exited ${code}`)));
  });
  try {
    const liveLease = invoke(capsuleRoot);
    assert.equal(liveLease.status, 125); assert.match(liveLease.stderr, /maintenance-flock/u);
    assert.equal(fs.existsSync(stateDirectory), false);
  } finally {
    holder.stdin.end();
    await new Promise(resolve => holder.once('exit', resolve));
  }
  console.log('ISSUE55_REFUSED live-maintenance-owner');
  // Genuine public claim producer, used ONLY to construct a disposable refusal
  // fixture. Delivery never acquires/releases the typed guard independently.
  const request = { lockDirectory: f.profile.lockDirectory,
    ...Object.fromEntries(['appDirectory', 'bridgeSha256', 'bundleSha256', 'legacyAppMode',
      'legacyAuthoritySha256', 'legacyComposeMode', 'legacyComposeSha256',
      'legacyMarkerMode', 'legacyMarkerSha256', 'nonce'].map(key => [key, initial.binding[key]])) };
  const producer = spawn(process.execPath, ['--input-type=module', '-e', [
    "import { acquireStagingCutoverHostLock } from '/candidate/scripts/staging-cutover-host-lock.js';",
    'const request = JSON.parse(process.argv[1]);',
    'const capability = acquireStagingCutoverHostLock({ ...request, ownerPid: process.pid });',
    "process.stdout.write(JSON.stringify(capability) + '\\n');",
    'process.stdin.resume();',
  ].join('\n'), JSON.stringify(request)], { stdio: ['pipe', 'pipe', 'pipe'] });
  const capability = await new Promise((resolve, reject) => {
    let output = '', errors = '';
    producer.once('error', reject);
    producer.stdout.on('data', bytes => {
      output += bytes.toString();
      if (output.includes('\n')) { try { resolve(JSON.parse(output.trim())); } catch (error) { reject(error); } }
    });
    producer.stderr.on('data', bytes => { errors += bytes.toString(); });
    producer.once('exit', code => reject(new Error(`typed fixture producer exited ${code}: ${errors}`)));
  });
  assert.equal(capability.owner.pid, producer.pid);
  assert.equal(capability.owner.bootId, currentBootId);
  const originalOwner = pin(approval.initialOwner.path);
  const adoptionNames = fs.readdirSync(f.profile.lockDirectory).filter(name => name !== 'owner.json');
  assert.equal(adoptionNames.length, 1);
  const adoptionPath = path.join(f.profile.lockDirectory, adoptionNames[0]);
  const adoption = JSON.parse(fs.readFileSync(adoptionPath));
  assert.equal(adoption.kind, 'ADOPTION');
  assert.equal(adoption.owner.pid, producer.pid);
  assert.equal(adoption.owner.bootId, currentBootId);
  assert.equal(adoption.predecessorSha256, hash(fs.readFileSync(approval.initialOwner.path)));
  try {
    const beforeApp = tree(f.appDirectory), beforeGuard = tree(f.profile.lockDirectory);
    const liveTyped = invoke(capsuleRoot);
    assert.equal(liveTyped.status, 125); assert.match(liveTyped.stderr, /HOST_OPERATION_LOCKED/u);
    assert.equal(fs.existsSync(stateDirectory), false);
    assert.deepEqual(tree(f.appDirectory), beforeApp); assert.deepEqual(tree(f.profile.lockDirectory), beforeGuard);
    console.log('ISSUE55_REFUSED real-live-typed-adoption-owner');
  } finally {
    const exited = new Promise(resolve => producer.once('exit', resolve));
    producer.stdin.end();
    assert.equal(await exited, 0);
  }
  assert.equal(fs.existsSync(`/proc/${producer.pid}`), false);
  const beforeMixedApp = tree(f.appDirectory), beforeMixedGuard = tree(f.profile.lockDirectory);
  const mixed = invoke(capsuleRoot);
  assert.equal(mixed.status, 125); assert.match(mixed.stderr, /mixed historical owner boots/u);
  assert.equal(fs.existsSync(stateDirectory), false);
  assert.deepEqual(tree(f.appDirectory), beforeMixedApp); assert.deepEqual(tree(f.profile.lockDirectory), beforeMixedGuard);
  assert.deepEqual(pin(approval.initialOwner.path), originalOwner);
  // Restore only the test fixture's original namespace, retaining the genuine
  // generated claim separately. No guard release/cleanup is part of delivery.
  fs.renameSync(adoptionPath, path.join(work, 'fixture-generated-mixed-boot-adoption.json'));
  console.log('ISSUE55_REFUSED real-dead-mixed-boot-adoption-chain');
  // A same-boot deletion cannot masquerade as a reboot by retaining the new profile.
  fs.writeFileSync(bootFile, `${priorBootId}\n`);
  const wrongKernel = invoke(capsuleRoot);
  assert.equal(wrongKernel.status, 125); assert.match(wrongKernel.stderr, /expected different kernel boot/u);
  fs.writeFileSync(bootFile, `${currentBootId}\n`);
  fs.mkdirSync(f.deadlineControlRoot, { mode: 0o700 });
  fs.writeFileSync(path.join(f.deadlineControlRoot, 'foreign'), 'foreign retained state\n', { mode: 0o600 });
  const foreignBefore = tree(f.deadlineControlRoot);
  const foreign = invoke(capsuleRoot);
  assert.equal(foreign.status, 125); assert.match(foreign.stderr, /foreign pre-existing volatile namespace/u);
  assert.deepEqual(tree(f.deadlineControlRoot), foreignBefore); assert.equal(fs.existsSync(stateDirectory), false);
  fs.renameSync(f.deadlineControlRoot, path.join(work, 'foreign-withheld'));
  // Existing partial preparation is deliberately not repaired by inference.
  fs.mkdirSync(stateDirectory, { mode: 0o700 });
  fs.writeFileSync(path.join(stateDirectory, 'intent.json'), '{}\n', { mode: 0o600 });
  const partialBefore = tree(stateDirectory);
  const partial = invoke(capsuleRoot);
  assert.equal(partial.status, 125); assert.match(partial.stderr, /durable preparation belongs to another transition/u);
  assert.deepEqual(tree(stateDirectory), partialBefore);
  fs.renameSync(stateDirectory, path.join(work, 'partial-withheld'));
  console.log('ISSUE55_REFUSED same-kernel foreign-namespace incomplete-preparation');
  const generationBefore = tree(f.generation), nodeBefore = tree(f.privateNodeDirectory);
  const guardBefore = tree(f.profile.lockDirectory);
  const journalBefore = pin(approval.journal.path);
  fs.writeFileSync(path.join(f.root, 'stop-after-recovery.once'), 'one-shot external fixture interruption\n', { mode: 0o600, flag: 'wx' });
  const stopped = invoke(capsuleRoot);
  assert.equal(stopped.error, undefined);
  assert.equal(stopped.signal, 'SIGKILL', `${stopped.stdout}\n${stopped.stderr}`);
  assert.match(stopped.stdout, /ISSUE55_CAPSULE_RECOVERED new-boot-controls-verified/u);
  assert.equal(fs.existsSync(path.join(stateDirectory, 'prepared.json')), true);
  assert.equal(fs.existsSync(path.join(stateDirectory, 'entered.json')), false);
  assert.deepEqual(tree(f.profile.lockDirectory), guardBefore); assert.deepEqual(pin(approval.journal.path), journalBefore);
  console.log('ISSUE55_PREPARED_PROCESS_INTERRUPTION_EXACT_RECORD_RETAINED');
  // These are alterations of disposable fixture files, never live operations.
  for (const [name, file, expected] of [
    ['foreign-prepared-state', path.join(stateDirectory, 'completed.json'), /preparation inventory/u],
    ['foreign-prepared-control', path.join(f.sessionControlRoot, 'foreign'), /prepared control namespace/u],
    ['foreign-prepared-upload', path.join(path.dirname(f.profile.args[0]), 'foreign'), /archive namespace/u],
  ]) {
    fs.writeFileSync(file, '{}\n', { mode: 0o600, flag: 'wx' });
    const before = tree(stateDirectory);
    const rejected = invoke(capsuleRoot);
    assert.equal(rejected.status, 125, `${rejected.stdout}\n${rejected.stderr}`);
    assert.match(rejected.stderr, expected); assert.deepEqual(tree(stateDirectory), before);
    fs.renameSync(file, path.join(work, name));
    console.log(`ISSUE55_REFUSED ${name}`);
  }
  const allocationReceipt = path.join(stateDirectory, 'allocation-1.json');
  const heldReceipt = path.join(work, 'original-allocation-receipt');
  fs.renameSync(allocationReceipt, heldReceipt);
  fs.writeFileSync(allocationReceipt, '{}\n', { mode: 0o600, flag: 'wx' });
  const changedReceipt = invoke(capsuleRoot);
  assert.equal(changedReceipt.status, 125); assert.match(changedReceipt.stderr, /boot-scoped allocation changed/u);
  fs.renameSync(allocationReceipt, path.join(work, 'changed-allocation-receipt'));
  assert.equal(spawnSync('/usr/bin/mkfifo', ['-m', '600', allocationReceipt]).status, 0);
  const fifoReceipt = invoke(capsuleRoot);
  assert.equal(fifoReceipt.status, 125); assert.match(fifoReceipt.stderr, /unsafe pinned file/u);
  fs.renameSync(allocationReceipt, path.join(work, 'fifo-allocation-receipt'));
  fs.renameSync(heldReceipt, allocationReceipt);
  const heldJournal = path.join(work, 'original-journal');
  fs.renameSync(approval.journal.path, heldJournal);
  fs.copyFileSync(heldJournal, approval.journal.path);
  const changedJournal = invoke(capsuleRoot);
  assert.equal(changedJournal.status, 125); assert.match(changedJournal.stderr, /file ino changed|protected file ino changed/u);
  fs.renameSync(approval.journal.path, path.join(work, 'changed-journal'));
  fs.renameSync(heldJournal, approval.journal.path);
  const foreignClaim = path.join(f.profile.lockDirectory, 'claim-foreign.json');
  fs.writeFileSync(foreignClaim, '{}\n', { mode: 0o600, flag: 'wx' });
  const ambiguous = invoke(capsuleRoot);
  assert.equal(ambiguous.status, 125); assert.match(ambiguous.stderr, /foreign or excessive state/u);
  fs.renameSync(foreignClaim, path.join(work, 'foreign-claim'));
  console.log('ISSUE55_REFUSED changed-allocation-receipt changed-journal ambiguous-typed-namespace');
  const complete = invoke(capsuleRoot);
  console.log(complete.stdout); console.log(complete.stderr);
  assert.equal(complete.error, undefined); assert.equal(complete.status, 0, `${complete.stdout}\n${complete.stderr}`);
  assert.match(complete.stdout, /ISSUE55_CAPSULE_COMPLETE/u);
  const retained = path.join(f.appDirectory, 'rollbacks', 'releases', `release-${f.profile.args[1]}.tar.gz`);
  assert.equal(hash(fs.readFileSync(retained)), f.profile.args[1]);
  assert.equal(fs.readFileSync(`${retained}.sha256`, 'utf8'), `${f.profile.args[1]}\n`);
  assert.equal(fs.readFileSync(path.join(f.appDirectory, '.release-sha256'), 'utf8'), `${f.profile.args[1]}\n`);
  assert.equal(fs.existsSync(f.profile.lockDirectory), false); assert.equal(fs.existsSync(approval.journal.path), false);
  assert.deepEqual(tree(f.generation), generationBefore); assert.deepEqual(tree(f.privateNodeDirectory), nodeBefore);
  assert.equal(fs.existsSync(path.join(stateDirectory, 'completed.json')), true);
  assert.doesNotMatch(fs.readFileSync(f.commandLog, 'utf8'), /docker\|(?:build|image tag|image rm|compose .* (?:up|down)|volume rm)/u);
  const prepared = JSON.parse(fs.readFileSync(path.join(stateDirectory, 'prepared.json')));
  assert.notDeepEqual(prepared.newDirectories[0].identity, receipt.continuationProfile.rootIdentities.deadline);
  assert.notDeepEqual(prepared.newDirectories[1].identity, receipt.continuationProfile.rootIdentities.session);
  assert.notEqual(prepared.newArchive.ino, approval.protectedFiles.find(pin => pin.path === f.profile.args[0]).ino);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(capsuleRoot, 'profile.json'))), receipt);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(capsuleRoot, 'approval.json'))), approval);
  console.log(JSON.stringify({ outcome: 'ISSUE55_ACTUAL_OLD_METADATA_ENTRY_COMPLETE', result,
    bootBoundary: 'SIMULATED kernel boot-ID bind mount; not an OS reboot',
    runtime: 'unchanged synthetic Docker/curl fixture, no live container/database proof',
    originalCommand: f.profile, durablePreparation: stateDirectory }));
}
