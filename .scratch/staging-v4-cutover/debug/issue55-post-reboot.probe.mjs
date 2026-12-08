// LOCAL ONLY. Real Linux lease, supervisors and historical metadata entry.
// A bind mount replaces only the kernel boot-ID observation: SIMULATED reboot.
// Docker/curl are synthetic external commands; there is no Docker socket/network.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawnSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { pathToFileURL } from 'node:url';

assert.equal(process.platform, 'linux');
assert.equal(process.version, 'v22.23.2');
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const debug = '/repo/.scratch/staging-v4-cutover/debug';
const source = fs.readFileSync(path.join(debug, 'issue54-capsule-metadata.probe.mjs'), 'utf8');
assert.equal(hash(Buffer.from(source)), 'f3f086ede7e645c0c3a69eb52ae2917607d3440abcb4765bdb7efcec8169be2c');
let prefix = source.slice(0, source.indexOf('const badBin ='));
assert.ok(prefix.endsWith('\n'));
prefix = prefix.replace("from './issue54-capsule-generator.mjs'", `from '${pathToFileURL(path.join(debug, 'issue54-capsule-generator.mjs'))}'`)
  .replace("from '../../../scripts/staging-runtime-authority.js'", "from 'file:///repo/scripts/staging-runtime-authority.js'")
  .replace(/new URL\('([^']+)', import.meta.url\)/gu, (_match, relative) =>
    `new URL(${JSON.stringify(pathToFileURL(path.resolve(debug, relative)).href)})`);
// Use the pinned fixture observer to stop after Compose publication and retire
// the supervised command before the historical recovery inspects its records.
const retirementSeam = "const allRetired = process.argv[2] === '--live-all-retired';";
assert.ok(prefix.includes(retirementSeam));
prefix = prefix.replace(retirementSeam, 'const allRetired = true;');
const seam = 'assert.ok(prefix.endsWith("\\n"));';
assert.ok(prefix.includes(seam));
prefix = prefix.replace(seam, seam + '\n' + [
  'prefix = prefix.replace("const args = [f.previous.archive,", [',
  '  "// The copied Compose fixture may retain the checkout owner and group.",',
  '  "await fs.chown(path.join(f.appDir, \'compose.staging.yml\'), process.getuid(), process.getgid());",',
  '  "const upload = path.join(root, \'volatile-upload\');",',
  '  "await fs.mkdir(upload, { mode: 0o700 });",',
  '  "const uploadedArchive = path.join(upload, \'bridge.tar.gz\');",',
  '  "await fs.copyFile(f.previous.archive, uploadedArchive); await fs.chmod(uploadedArchive, 0o600);",',
  '  "const args = [uploadedArchive,",',
  '].join("\\n"));',
].join('\n'));
// The external Docker executable is frozen in the original local approval.
// Its one-shot kill runs only after the durable prepared record exists.
prefix = prefix.replace("const stopAfterRecovery = path.join(f.root, 'stop-after-recovery.once');",
  "const stopAfterRecovery = path.join(f.root, 'stop-after-recovery.once');\n"
  + "const issue55PreparedPath = path.join(path.dirname(f.profile.lockDirectory), '.post-reboot-cutover-' + JSON.parse(fs.readFileSync(path.join(f.profile.lockDirectory, 'owner.json'))).binding.nonce, 'prepared.json');");
prefix = prefix.replace('if [ -f ${shell(stopAfterRecovery)} ] &&',
  'if [ -f ${shell(stopAfterRecovery)} ] && [ -f ${shell(issue55PreparedPath)} ] &&');
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'issue55-probe-'));
const prepare = path.join(work, 'prepare.mjs');
fs.writeFileSync(prepare, prefix + '\nconsole.log("ISSUE55_FIXTURE " + JSON.stringify({ f, receipt, approval, profilePath, approvalPath, capsuleRoot, candidateDigest }));\n');
const prepared = spawnSync(process.execPath, [prepare], { encoding: 'utf8', timeout: 360_000, maxBuffer: 16 * 1024 * 1024 });
assert.equal(prepared.error, undefined);
assert.equal(prepared.status, 0, `${prepared.stdout}\n${prepared.stderr}`);
const { f, receipt, approval, profilePath, approvalPath, capsuleRoot, candidateDigest } = JSON.parse(prepared.stdout.split(/\r?\n/u)
  .findLast(line => line.startsWith('ISSUE55_FIXTURE ')).slice('ISSUE55_FIXTURE '.length));
console.log(`ISSUE55_FIXTURE ${f.root}`);
const { buildIssue54Capsule } = await import(pathToFileURL(path.join(debug, 'issue54-capsule-generator.mjs')));
await buildIssue54Capsule({ sourceDirectory: '/candidate/scripts', expectedBundleDigest: candidateDigest,
  profilePath, expectedProfileSha256: hash(fs.readFileSync(profilePath)),
  approvalPath, expectedApprovalSha256: hash(fs.readFileSync(approvalPath)), outputDirectory: capsuleRoot, capsuleRoot });
const priorBootId = fs.readFileSync('/proc/sys/kernel/random/boot_id', 'utf8').trim();
const initial = JSON.parse(fs.readFileSync(approval.initialOwner.path));
assert.equal(initial.owner.bootId, priorBootId);
const bootFile = path.join(work, 'simulated-kernel-boot-id');
const currentBootId = randomUUID();
fs.writeFileSync(bootFile, `${currentBootId}\n`);
const mounted = spawnSync('/usr/bin/mount', ['--bind', bootFile, '/proc/sys/kernel/random/boot_id'], { encoding: 'utf8' });
assert.equal(mounted.status, 0, mounted.stderr);
assert.equal(fs.readFileSync('/proc/sys/kernel/random/boot_id', 'utf8').trim(), currentBootId);
// Withhold only these exact known local fixture allocations. Their replacement
// does not assert old inode continuity or simulate retirement of live processes.
for (const [index, original] of [f.deadlineControlRoot, f.sessionControlRoot, path.dirname(f.profile.args[0])].entries()) {
  assert.ok(original.startsWith(`${f.root}/`) && original !== f.root);
  fs.renameSync(original, path.join(work, `lost-volatile-${index}`));
  assert.equal(fs.existsSync(original), false);
}
const invoke = (root, extra = []) => spawnSync('/usr/bin/python3', ['-I', '-S', '-B', path.join(root, 'bootstrap.py'), ...extra],
  { encoding: 'utf8', timeout: 360_000, maxBuffer: 16 * 1024 * 1024 });
const old = invoke(capsuleRoot);
assert.equal(old.error, undefined);
console.log(`ISSUE55_OLD_R2_REFUSAL ${old.status} ${old.stderr.trim()}`);
if (process.argv.includes('--red')) assert.equal(old.status, 0,
  'RED: old verified delivery cannot continue the same journal after simulated changed boot and absent volatile roots');
assert.equal(old.status, 125);
assert.equal(fs.existsSync(f.profile.lockDirectory), true);
assert.equal(fs.existsSync(approval.journal.path), true);
console.log('ISSUE55_RED_CONFIRMED_SIMULATED_BOOT_BOUNDARY');
const { runPostRebootProbe } = await import('./issue55-post-reboot-cases.mjs');
await runPostRebootProbe({ f, receipt, approval, profilePath, approvalPath, candidateDigest,
  work, bootFile, priorBootId, currentBootId, invoke });
