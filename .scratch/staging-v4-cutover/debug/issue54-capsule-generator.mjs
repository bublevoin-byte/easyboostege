// LOCAL BUILD ONLY. This never installs helpers or reads a live machine.
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { captureHelperBundle } from '../../../scripts/staging-helper-bundle.js';

const templates = path.dirname(fileURLToPath(import.meta.url));
const digest = (bytes) => createHash('sha256').update(bytes).digest('hex');
const canonical = (value, role) => {
  if (typeof value !== 'string' || !path.isAbsolute(value) || path.resolve(value) !== value
      || path.dirname(value) === value) throw new Error(`${role} must be a canonical absolute path`);
  return value;
};
const readPinned = (file, expected, role) => {
  if (!/^[a-f0-9]{64}$/u.test(expected ?? '')) throw new Error(`${role} expected SHA256 is required`);
  const before = fs.lstatSync(file, { bigint: true });
  if (!before.isFile() || before.isSymbolicLink() || before.nlink !== 1n) {
    throw new Error(`${role} must be a real single-link file`);
  }
  const fd = fs.openSync(file, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW);
  try {
    const bytes = fs.readFileSync(fd);
    const after = fs.lstatSync(file, { bigint: true });
    const opened = fs.fstatSync(fd, { bigint: true });
    for (const key of ['dev', 'ino', 'mode', 'uid', 'gid', 'size', 'mtimeNs', 'ctimeNs']) {
      if (before[key] !== after[key] || before[key] !== opened[key]) throw new Error(`${role} changed`);
    }
    if (digest(bytes) !== expected) throw new Error(`${role} SHA256 mismatch`);
    return bytes;
  } finally { fs.closeSync(fd); }
};

export async function buildIssue54Capsule({ sourceDirectory, expectedBundleDigest,
  profilePath, expectedProfileSha256, approvalPath, expectedApprovalSha256,
  outputDirectory, capsuleRoot }) {
  canonical(sourceDirectory, 'accepted source directory');
  canonical(outputDirectory, 'new local output directory');
  canonical(capsuleRoot, 'fixed eventual capsule root');
  const captured = captureHelperBundle({ sourceDirectory });
  if (captured.bundleDigest !== expectedBundleDigest) throw new Error('accepted source bundle digest mismatch');
  const profileBytes = readPinned(profilePath, expectedProfileSha256, 'original profile');
  const approvalBytes = readPinned(approvalPath, expectedApprovalSha256, 'owner approval');
  const profile = JSON.parse(profileBytes);
  const approval = JSON.parse(approvalBytes);
  const original = profile.continuationProfile;
  if (approval.protocol !== 'easyboost-issue54-capsule-approval-v1'
      || approval.capsuleRoot !== capsuleRoot || approval.installRoot !== profile.installRoot
      || !Array.isArray(original?.args) || original.args.length !== 9
      || original.args.some((value) => typeof value !== 'string')
      || original.args[7] !== 'immutable-archive-v4'
      || original.args[8] !== approval.oldBundleDigest
      || original.script !== path.join(profile.installRoot, 'generations',
        approval.oldBundleDigest, 'staging-cutover.sh')) {
    throw new Error('approval differs from the immutable original cutover profile');
  }
  for (const [role, value] of Object.entries({ installRoot: profile.installRoot,
    deadlineControlRoot: profile.deadlineControlRoot, sessionControlRoot: profile.sessionControlRoot,
    originalArchive: original.args[0], appDirectory: original.appDirectory,
    lockDirectory: original.lockDirectory })) canonical(value, role);
  if (capsuleRoot === profile.installRoot || capsuleRoot.startsWith(`${profile.installRoot}/`)) {
    throw new Error('repair capsule must stay outside the original installation');
  }
  const helperRelative = `helpers/${captured.bundleDigest}`;
  const payloads = [
    { name: 'profile.json', bytes: profileBytes, mode: 0o444 },
    { name: 'approval.json', bytes: approvalBytes, mode: 0o444 },
    { name: 'entry.mjs', bytes: fs.readFileSync(path.join(templates, 'issue54-capsule-entry.mjs')), mode: 0o444 },
    { name: 'maintenance-adapter.mjs', bytes: fs.readFileSync(path.join(templates, 'issue54-maintenance-adapter.mjs')), mode: 0o444 },
    { name: 'package.json', bytes: Buffer.from('{"type":"module"}\n'), mode: 0o444 },
    ...captured.records.map((record) => ({ name: `${helperRelative}/${record.name}`,
      bytes: record.bytes, mode: Number.parseInt(record.mode, 8) })),
    { name: `${helperRelative}/staging-release-bundle.json`, bytes: captured.manifestBytes, mode: 0o444 },
  ].sort((first, second) => first.name.localeCompare(second.name, 'en'));
  const manifest = { protocol: 'easyboost-issue54-capsule-v1', newBundleDigest: captured.bundleDigest,
    profileSha256: expectedProfileSha256, approvalSha256: expectedApprovalSha256,
    directories: [{ name: '.', mode: 0o700 }, { name: 'helpers', mode: 0o555 },
      { name: helperRelative, mode: 0o555 }],
    files: payloads.map((record) => ({ name: record.name, bytes: record.bytes.length,
      mode: record.mode, sha256: digest(record.bytes) })) };
  const manifestBytes = Buffer.from(`${JSON.stringify(manifest)}\n`);
  const manifestSha256 = digest(manifestBytes);
  let bootstrap = fs.readFileSync(path.join(templates, 'issue54-capsule-bootstrap.py'), 'utf8');
  for (const [token, value] of Object.entries({ __CAPSULE_ROOT_JSON__: capsuleRoot,
    __MANIFEST_SHA256_JSON__: manifestSha256, __PROFILE_SHA256_JSON__: expectedProfileSha256,
    __APPROVAL_SHA256_JSON__: expectedApprovalSha256 })) {
    if (!bootstrap.includes(token)) throw new Error(`bootstrap template is missing ${token}`);
    bootstrap = bootstrap.replaceAll(token, JSON.stringify(value));
  }
  // Never overwrite an earlier capsule, profile, generation or output directory.
  fs.mkdirSync(outputDirectory, { mode: 0o700 });
  fs.mkdirSync(path.join(outputDirectory, 'helpers'), { mode: 0o700 });
  fs.mkdirSync(path.join(outputDirectory, helperRelative), { mode: 0o700 });
  for (const record of payloads) fs.writeFileSync(path.join(outputDirectory, record.name),
    record.bytes, { mode: record.mode, flag: 'wx' });
  fs.writeFileSync(path.join(outputDirectory, 'manifest.json'), manifestBytes, { mode: 0o444, flag: 'wx' });
  fs.writeFileSync(path.join(outputDirectory, 'bootstrap.py'), bootstrap, { mode: 0o444, flag: 'wx' });
  fs.chmodSync(path.join(outputDirectory, helperRelative), 0o555);
  fs.chmodSync(path.join(outputDirectory, 'helpers'), 0o555);
  return Object.freeze({ capsuleRoot, outputDirectory, newBundleDigest: captured.bundleDigest,
    originalProfileSha256: expectedProfileSha256, approvalSha256: expectedApprovalSha256,
    manifestSha256, bootstrapSha256: digest(Buffer.from(bootstrap)) });
}
