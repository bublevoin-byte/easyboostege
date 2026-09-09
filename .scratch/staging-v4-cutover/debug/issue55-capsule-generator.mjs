// LOCAL BUILD ONLY. The original R2 templates/profile/approval stay immutable.
// Narrow, cardinality-checked edits derive a separately hashed issue55 capsule.
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { captureHelperBundle } from '../../../scripts/staging-helper-bundle.js';

const templates = path.dirname(fileURLToPath(import.meta.url));
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
function replace(source, old, next) {
  if (source.split(old).length !== 2) throw new Error('issue55 template seam changed or is ambiguous');
  return source.replace(old, next);
}
function template(name, expected) {
  const bytes = fs.readFileSync(path.join(templates, name));
  if (hash(bytes) !== expected) throw new Error(`frozen issue54 template changed: ${name}`);
  return bytes.toString();
}
function pinned(file, sha256) {
  const stat = fs.lstatSync(file);
  if (!stat.isFile() || stat.isSymbolicLink() || stat.nlink !== 1) throw new Error('capsule input is not a single-link file');
  const bytes = fs.readFileSync(file);
  if (hash(bytes) !== sha256) throw new Error('capsule input digest differs');
  return bytes;
}

export async function buildIssue55Capsule({ sourceDirectory, expectedBundleDigest,
  profilePath, expectedProfileSha256, approvalPath, expectedApprovalSha256,
  transitionPath, expectedTransitionSha256, outputDirectory, capsuleRoot }) {
  for (const file of [sourceDirectory, outputDirectory, capsuleRoot]) {
    if (!path.isAbsolute(file) || path.resolve(file) !== file || path.dirname(file) === file) throw new Error('noncanonical capsule path');
  }
  const captured = captureHelperBundle({ sourceDirectory });
  if (captured.bundleDigest !== expectedBundleDigest) throw new Error('accepted helper closure changed');
  const profileBytes = pinned(profilePath, expectedProfileSha256);
  const approvalBytes = pinned(approvalPath, expectedApprovalSha256);
  const transitionBytes = pinned(transitionPath, expectedTransitionSha256);
  const profile = JSON.parse(profileBytes), transition = JSON.parse(transitionBytes);
  if (transition.protocol !== 'easyboost-post-reboot-cutover-v1' || transition.capsuleRoot !== capsuleRoot
      || transition.originalProfileSha256 !== expectedProfileSha256 || transition.originalApprovalSha256 !== expectedApprovalSha256
      || capsuleRoot === profile.installRoot || capsuleRoot.startsWith(`${profile.installRoot}/`)) {
    throw new Error('post-reboot capsule binding differs');
  }
  let entry = template('issue54-capsule-entry.mjs', '63d20b188eb283de4c77fc5c532a5dc22ccdbeffa2e6167f3b6f9f0c2e586a4b');
  entry = entry.replaceAll('ISSUE54_', 'ISSUE55_').replaceAll('easyboost-issue54-capsule-v1', 'easyboost-issue55-capsule-v1');
  entry = replace(entry, 'original-controls-retired', 'new-boot-controls-verified');
  entry = replace(entry, 'return { manifest, profile, approval };', `const transition = JSON.parse(stableFile(path.join(root, 'transition.json'), { mode: 0o444 }));
  return { manifest, profile, approval, transition };`);
  entry = replace(entry, 'const { manifest, profile, approval } = verifyClosure();', 'const { manifest, profile, approval, transition } = verifyClosure();');
  entry = replace(entry, 'approval.capsuleRoot !== root', 'transition.capsuleRoot !== root');
  entry = replace(entry, "const { createPinnedMaintenanceAdapter } = await import(pathToFileURL(path.join(root, 'maintenance-adapter.mjs')).href);", `const { createPostRebootContinuation } = await import(pathToFileURL(path.join(root, 'post-reboot.mjs')).href);
  const postboot = await createPostRebootContinuation({ profile, approval, transition, helperDirectory: helpers,
    originalProfileBytes: stableFile(path.join(root, 'profile.json'), { sha256: manifest.profileSha256 }),
    originalApprovalBytes: stableFile(path.join(root, 'approval.json'), { sha256: manifest.approvalSha256 }) });`);
  entry = replace(entry, ",\n    path.dirname(original.args[0])];", '];');
  entry = replace(entry, 'const verifyPins = async ({ completed = false } = {}) => {', 'const verifyPins = async ({ completed = false, prepared = true } = {}) => {');
  entry = replace(entry, "path.join(original.appDirectory, '.staging-release.lock'), original.args[0]", "path.join(original.appDirectory, '.staging-release.lock')");
  const rootStart = "    for (const [label, controlRoot] of [['deadline', profile.deadlineControlRoot], ['session', profile.sessionControlRoot]]) {";
  const rootEnd = '    await bundle.verifyInstalledHelperGeneration';
  const start = entry.indexOf(rootStart), end = entry.indexOf(rootEnd, start);
  if (start < 0 || end < start) throw new Error('original root check seam missing');
  entry = entry.slice(0, start) + '    postboot.assertPersistent({ completed });\n    if (prepared) postboot.assertPrepared();\n' + entry.slice(end);
  entry = replace(entry, "  phase = 'preflight';\n  await verifyPins();", "  phase = 'preflight';\n  await verifyPins({ prepared: false });");
  entry = replace(entry, '  verifyRuntime();\n  await verifyPins();\n  verifyExecution();', '  verifyRuntime();\n  await verifyPins({ prepared: false });\n  verifyExecution();');
  entry = replace(entry, `  const prepareMaintenance = await createPinnedMaintenanceAdapter({ installRoot: profile.installRoot,
    helperDirectory: helpers, deadlineControlRoot: profile.deadlineControlRoot,
    sessionControlRoot: profile.sessionControlRoot, continuationProfile: original });`, `  phase = 'post-reboot-prepare';
  postboot.prepare();
  const prepareMaintenance = postboot.prepareMaintenance;`);
  entry = replace(entry, "  phase = 'resume-original';", "  phase = 'resume-original';\n  postboot.beginEntry();");
  entry = replace(entry, '  console.log(`ISSUE55_CAPSULE_COMPLETE', `  postboot.complete({ bridgeSha256: original.args[1], oldBundleDigest: approval.oldBundleDigest,
    newBundleDigest: manifest.newBundleDigest });
  console.log(\`ISSUE55_CAPSULE_COMPLETE`);
  let bootstrap = template('issue54-capsule-bootstrap.py', 'aa75c9a085154bef7dd097e4f846d5379b319d571cfbec220d79294822a954db');
  bootstrap = bootstrap.replaceAll('easyboost-issue54-capsule-v1', 'easyboost-issue55-capsule-v1')
    .replaceAll('issue54-capsule-bootstrap-refused', 'issue55-capsule-bootstrap-refused');
  bootstrap = replace(bootstrap, '            and approval.get("capsuleRoot") == CAPSULE_ROOT,', '            and isinstance(approval.get("capsuleRoot"), str),');
  bootstrap = replace(bootstrap, '        directory(location)\n        assert_pin(DIRECTORIES[location][1], record, True)', `        if location == "/tmp" or location == os.path.dirname(continuation["args"][0]):
            # Historical volatile identities remain frozen in approval.json.
            # The authenticated issue55 entry separately proves and provisions them.
            continue
        directory(location)
        assert_pin(DIRECTORIES[location][1], record, True)`);
  const helperRelative = `helpers/${captured.bundleDigest}`;
  const payloads = [
    { name: 'profile.json', bytes: profileBytes, mode: 0o444 },
    { name: 'approval.json', bytes: approvalBytes, mode: 0o444 },
    { name: 'transition.json', bytes: transitionBytes, mode: 0o444 },
    { name: 'entry.mjs', bytes: Buffer.from(entry), mode: 0o444 },
    { name: 'post-reboot.mjs', bytes: fs.readFileSync(path.join(templates, 'issue55-post-reboot.mjs')), mode: 0o444 },
    { name: 'maintenance-adapter.mjs', bytes: fs.readFileSync(path.join(templates, 'issue54-maintenance-adapter.mjs')), mode: 0o444 },
    { name: 'package.json', bytes: Buffer.from('{"type":"module"}\n'), mode: 0o444 },
    ...captured.records.map(item => ({ name: `${helperRelative}/${item.name}`, bytes: item.bytes, mode: Number.parseInt(item.mode, 8) })),
    { name: `${helperRelative}/staging-release-bundle.json`, bytes: captured.manifestBytes, mode: 0o444 },
  ].sort((a, b) => a.name.localeCompare(b.name, 'en'));
  const manifest = { protocol: 'easyboost-issue55-capsule-v1', newBundleDigest: captured.bundleDigest,
    profileSha256: expectedProfileSha256, approvalSha256: expectedApprovalSha256,
    directories: [{ name: '.', mode: 0o700 }, { name: 'helpers', mode: 0o555 }, { name: helperRelative, mode: 0o555 }],
    files: payloads.map(item => ({ name: item.name, bytes: item.bytes.length, mode: item.mode, sha256: hash(item.bytes) })) };
  const manifestBytes = Buffer.from(`${JSON.stringify(manifest)}\n`);
  for (const [token, value] of Object.entries({ __CAPSULE_ROOT_JSON__: capsuleRoot,
    __MANIFEST_SHA256_JSON__: hash(manifestBytes), __PROFILE_SHA256_JSON__: expectedProfileSha256,
    __APPROVAL_SHA256_JSON__: expectedApprovalSha256 })) bootstrap = replace(bootstrap, token, JSON.stringify(value));
  fs.mkdirSync(outputDirectory, { mode: 0o700 });
  fs.mkdirSync(path.join(outputDirectory, 'helpers'), { mode: 0o700 });
  fs.mkdirSync(path.join(outputDirectory, helperRelative), { mode: 0o700 });
  for (const item of payloads) fs.writeFileSync(path.join(outputDirectory, item.name), item.bytes, { mode: item.mode, flag: 'wx' });
  fs.writeFileSync(path.join(outputDirectory, 'manifest.json'), manifestBytes, { mode: 0o444, flag: 'wx' });
  fs.writeFileSync(path.join(outputDirectory, 'bootstrap.py'), bootstrap, { mode: 0o444, flag: 'wx' });
  fs.chmodSync(path.join(outputDirectory, helperRelative), 0o555);
  fs.chmodSync(path.join(outputDirectory, 'helpers'), 0o555);
  return { capsuleRoot, newBundleDigest: captured.bundleDigest, manifestSha256: hash(manifestBytes),
    bootstrapSha256: hash(Buffer.from(bootstrap)), transitionSha256: expectedTransitionSha256 };
}
