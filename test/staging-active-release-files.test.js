import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { gunzipSync, gzipSync } from 'node:zlib';

import { createReleaseArchive } from '../scripts/staging-release-archive.js';
import * as runtimeAuthority from '../scripts/staging-runtime-authority.js';

async function activeRelease(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'easyboost-active-release-files-'));
  const identity = fs.lstatSync(root, { bigint: true });
  t.after(() => {
    const current = fs.lstatSync(root, { bigint: true });
    assert.ok(current.isDirectory() && !current.isSymbolicLink());
    assert.equal(current.dev, identity.dev);
    assert.equal(current.ino, identity.ino);
    assert.equal(path.dirname(root), os.tmpdir());
    fs.rmSync(root, { recursive: true });
  });
  const appDirectory = path.join(root, 'app');
  const releaseStore = path.join(appDirectory, 'rollbacks', 'releases');
  fs.mkdirSync(releaseStore, { recursive: true, mode: 0o700 });
  fs.writeFileSync(path.join(appDirectory, 'compose.staging.yml'), 'services: {}\n');
  fs.writeFileSync(path.join(appDirectory, 'payload.txt'), 'active payload\n');
  const expectedArchive = path.join(root, 'expected.tar.gz');
  const { sha256: expectedSha256 } = await createReleaseArchive({
    sourceDirectory: appDirectory, files: ['compose.staging.yml', 'payload.txt'],
    outputPath: expectedArchive,
  });
  const archivePath = path.join(releaseStore, `release-${expectedSha256}.tar.gz`);
  fs.copyFileSync(expectedArchive, archivePath);
  fs.chmodSync(archivePath, 0o600);
  fs.writeFileSync(`${archivePath}.sha256`, `${expectedSha256}\n`, { mode: 0o600 });
  const marker = path.join(appDirectory, '.release-sha256');
  fs.writeFileSync(marker, `${expectedSha256}\n`, { mode: 0o600 });
  return { root, appDirectory, releaseStore, expectedSha256, expectedArchive, archivePath, marker };
}

test('active release files read the canonical active marker afresh before retained files', async (t) => {
  const release = await activeRelease(t);
  assert.equal(await runtimeAuthority.verifyActiveReleaseFiles(release), undefined);
  fs.unlinkSync(release.archivePath);
  for (const value of ['malformed\n', release.expectedSha256, `${release.expectedSha256}\r\n`,
    `${release.expectedSha256.toUpperCase()}\n`, `${'0'.repeat(64)}\n`]) {
    fs.writeFileSync(release.marker, value);
    await assert.rejects(runtimeAuthority.verifyActiveReleaseFiles(release), /active release marker/u);
  }
  fs.unlinkSync(release.marker);
  await assert.rejects(runtimeAuthority.verifyActiveReleaseFiles(release), /active release marker.*missing/u);
});

test('active release files retain exact archive and sidecar proofs before the independent archive', async (t) => {
  const release = await activeRelease(t);
  fs.unlinkSync(release.expectedArchive);
  fs.writeFileSync(`${release.archivePath}.sha256`, `${'0'.repeat(64)}\n`);
  await assert.rejects(runtimeAuthority.verifyActiveReleaseFiles(release), /active retained release archive verification failed/u);
  fs.writeFileSync(`${release.archivePath}.sha256`, `${release.expectedSha256}\n`);
  fs.writeFileSync(release.archivePath, 'invalid archive');
  await assert.rejects(runtimeAuthority.verifyActiveReleaseFiles(release), /active retained release archive verification failed/u);
  const sha = createHash('sha256').update('invalid archive').digest('hex');
  const archivePath = path.join(release.releaseStore, `release-${sha}.tar.gz`);
  fs.renameSync(release.archivePath, archivePath);
  fs.writeFileSync(`${archivePath}.sha256`, `${sha}\n`, { mode: 0o600 });
  fs.writeFileSync(release.marker, `${sha}\n`);
  await assert.rejects(runtimeAuthority.verifyActiveReleaseFiles({ ...release, expectedSha256: sha }), /unsafe release archive/u);
});

test('active release files hash independent expected archive bytes afresh before inspecting the tree', async (t) => {
  const release = await activeRelease(t);
  assert.equal(await runtimeAuthority.verifyActiveReleaseFiles(release), undefined);
  fs.unlinkSync(path.join(release.appDirectory, 'payload.txt'));
  const replacement = path.join(release.root, 'replacement');
  fs.writeFileSync(replacement, 'different independent archive');
  fs.renameSync(release.expectedArchive, path.join(release.root, 'original-expected'));
  fs.renameSync(replacement, release.expectedArchive);
  await assert.rejects(runtimeAuthority.verifyActiveReleaseFiles(release), /expected release archive.*SHA-256/u);
  fs.unlinkSync(release.expectedArchive);
  await assert.rejects(runtimeAuthority.verifyActiveReleaseFiles(release), /expected release archive.*missing/u);
  fs.mkdirSync(release.expectedArchive);
  await assert.rejects(runtimeAuthority.verifyActiveReleaseFiles(release), /expected release archive.*regular/u);
});

test('active release files reject a missing, extra or changed active tree entry after fresh archive checks', async (t) => {
  const release = await activeRelease(t);
  const payload = path.join(release.appDirectory, 'payload.txt');
  fs.unlinkSync(payload);
  await assert.rejects(runtimeAuthority.verifyActiveReleaseFiles(release), /live tree file missing/u);
  fs.writeFileSync(payload, 'changed payload\n');
  await assert.rejects(runtimeAuthority.verifyActiveReleaseFiles(release), /live tree bytes mismatch/u);
  fs.writeFileSync(payload, 'active payload\n');
  const extra = path.join(release.appDirectory, 'extra.txt');
  fs.writeFileSync(extra, 'extra\n');
  await assert.rejects(runtimeAuthority.verifyActiveReleaseFiles(release), /undeclared live tree file/u);
  fs.unlinkSync(extra);
  assert.equal(await runtimeAuthority.verifyActiveReleaseFiles(release), undefined);
});

function activeFilesCli(release, args = [release.appDirectory, release.releaseStore,
  release.expectedSha256, release.expectedArchive]) {
  return spawnSync(process.execPath, [path.resolve('scripts/staging-runtime-authority.js'),
    'verify-active-release-files', ...args], { encoding: 'utf8', timeout: 5000, maxBuffer: 4096 });
}

test('active release files CLI accepts exactly four fixed arguments and is silent on success', async (t) => {
  const release = await activeRelease(t);
  const result = activeFilesCli(release);
  assert.equal(result.error, undefined);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stdout, '');
  assert.equal(result.stderr, '');
  const args = [release.appDirectory, release.releaseStore, release.expectedSha256, release.expectedArchive];
  for (const changed of [[], args.slice(0, 3), [...args, 'extra'], ['--command', 'true'],
    [release.appDirectory, release.releaseStore, 'invalid', release.expectedArchive]]) {
    const rejected = activeFilesCli(release, changed);
    assert.equal(rejected.status, 1);
    assert.equal(rejected.stdout, '');
  }
  fs.writeFileSync(release.marker, `${'0'.repeat(64)}\n`);
  assert.equal(activeFilesCli(release).status, 1);
});

const shellPath = (value) => process.platform === 'win32'
  ? value.replaceAll('\\', '/').replace(/^([A-Za-z]):/u, (_, drive) => `/${drive.toLowerCase()}`) : value;

function activeFilesShell(release, body) {
  return spawnSync(process.platform === 'win32' ? 'C:\\Program Files\\Git\\bin\\bash.exe' : '/bin/bash',
    ['--noprofile', '--norc', '-c', [
      'source "$1" || exit', 'app_dir="$2"; release_store="$3"; sha="$4"; expected_archive="$5"; trace="$6"',
      body,
    ].join('\n'), 'active-files-test', shellPath(path.resolve('scripts/staging-release-common.sh')),
    shellPath(release.appDirectory), shellPath(release.releaseStore), release.expectedSha256,
    shellPath(release.expectedArchive), shellPath(path.join(release.root, 'bounded-calls'))], {
      encoding: 'utf8', timeout: 10000, maxBuffer: 8192,
      env: { PATH: process.platform === 'win32' ? process.env.PATH
        : `${path.dirname(process.execPath)}:/usr/bin:/bin`, LANG: 'C' },
    });
}

test('shell active release files use one fixed 60-second call with the real four arguments', async (t) => {
  const release = await activeRelease(t);
  const result = activeFilesShell(release, [
    'run_bounded() { printf "%s\\n" "$@" >> "$trace"; shift; "$@"; }',
    'verify_active_release_files "$sha" "$expected_archive"',
  ].join('\n'));
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stdout, '');
  assert.equal(result.stderr, '');
  assert.deepEqual(fs.readFileSync(path.join(release.root, 'bounded-calls'), 'utf8').trimEnd().split('\n'),
    ['60', 'node', shellPath(path.resolve('scripts/staging-runtime-authority.js')),
      'verify-active-release-files', shellPath(release.appDirectory), shellPath(release.releaseStore),
      release.expectedSha256, shellPath(release.expectedArchive)]);
});

for (const target of ['archive', 'sidecar']) {
  const fileFor = (release) => target === 'archive' ? release.archivePath : `${release.archivePath}.sha256`;
  test(`active release files reject missing, non-regular and hard-linked retained ${target}`, async (t) => {
    const release = await activeRelease(t);
    const file = fileFor(release);
    const original = `${file}.original`;
    fs.renameSync(file, original);
    await assert.rejects(runtimeAuthority.verifyActiveReleaseFiles(release), /missing or unreadable/u);
    fs.mkdirSync(file);
    await assert.rejects(runtimeAuthority.verifyActiveReleaseFiles(release), /regular no-follow/u);
    fs.rmdirSync(file);
    fs.linkSync(original, file);
    await assert.rejects(runtimeAuthority.verifyActiveReleaseFiles(release), /single-link/u);
  });

  test(`active release files reject symlinked and non-private retained ${target}`, {
    skip: process.platform === 'win32',
  }, async (t) => {
    const release = await activeRelease(t);
    const file = fileFor(release);
    fs.chmodSync(file, 0o644);
    await assert.rejects(runtimeAuthority.verifyActiveReleaseFiles(release), /exact private owner and mode/u);
    fs.chmodSync(file, 0o600);
    const original = `${file}.original`;
    fs.renameSync(file, original);
    fs.symlinkSync(original, file);
    await assert.rejects(runtimeAuthority.verifyActiveReleaseFiles(release), /regular no-follow/u);
  });

  test(`active release files reject foreign-owned retained ${target}`, {
    skip: process.platform === 'win32' || process.getuid() !== 0,
  }, async (t) => {
    const release = await activeRelease(t);
    fs.chownSync(fileFor(release), 1, 1);
    await assert.rejects(runtimeAuthority.verifyActiveReleaseFiles(release), /exact private owner and mode/u);
  });

  test(`active release files reprove retained ${target} after real archive validation`, async (t) => {
    const release = await activeRelease(t);
    const file = fileFor(release);
    const pending = runtimeAuthority.verifyActiveReleaseFiles(release);
    // The real archive validator's await yields before the pair's final reproof.
    const bytes = fs.readFileSync(file);
    bytes[0] ^= 1;
    fs.writeFileSync(file, bytes);
    await assert.rejects(pending, /identity or bytes changed/u);
    const repaired = await activeRelease(t);
    const replacedFile = fileFor(repaired);
    const replaced = runtimeAuthority.verifyActiveReleaseFiles(repaired);
    fs.copyFileSync(replacedFile, `${replacedFile}.replacement`);
    fs.chmodSync(`${replacedFile}.replacement`, 0o600);
    fs.renameSync(replacedFile, `${replacedFile}.old`);
    fs.renameSync(`${replacedFile}.replacement`, replacedFile);
    await assert.rejects(replaced, /identity or bytes changed/u);
  });
}

test('active release files reject noncanonical sidecar lines and archive contents even with matching digests', async (t) => {
  const release = await activeRelease(t);
  for (const line of [release.expectedSha256, `${release.expectedSha256}\r\n`,
    `${release.expectedSha256.toUpperCase()}\n`, `${release.expectedSha256}\nextra\n`]) {
    fs.writeFileSync(`${release.archivePath}.sha256`, line);
    await assert.rejects(runtimeAuthority.verifyActiveReleaseFiles(release), /active retained checksum sidecar/u);
  }
  const original = gunzipSync(fs.readFileSync(release.archivePath));
  for (const kind of ['traversal', 'symlink']) {
    const tar = Buffer.from(original);
    if (kind === 'traversal') {
      tar.fill(0, 0, 100);
      tar.write('../escape', 0, 'ascii');
    } else tar[156] = '2'.charCodeAt(0);
    tar.fill(0x20, 148, 156);
    const checksum = tar.subarray(0, 512).reduce((sum, byte) => sum + byte, 0);
    tar.write(`${checksum.toString(8).padStart(6, '0')}\0 `, 148, 'ascii');
    const bytes = gzipSync(tar, { level: 9 });
    bytes[9] = 0xff;
    const sha = createHash('sha256').update(bytes).digest('hex');
    const archivePath = path.join(release.releaseStore, `release-${sha}.tar.gz`);
    fs.writeFileSync(archivePath, bytes, { mode: 0o600 });
    fs.writeFileSync(`${archivePath}.sha256`, `${sha}\n`, { mode: 0o600 });
    fs.writeFileSync(release.marker, `${sha}\n`);
    await assert.rejects(runtimeAuthority.verifyActiveReleaseFiles({ ...release, expectedSha256: sha }),
      /unsafe release archive:.*(?:traversal|member name|regular|unsupported)/u);
  }
});

test('active release files re-read an independently replaced archive after the retained pair yields', async (t) => {
  const release = await activeRelease(t);
  const pending = runtimeAuthority.verifyActiveReleaseFiles(release);
  fs.renameSync(release.expectedArchive, `${release.expectedArchive}.original`);
  fs.writeFileSync(release.expectedArchive, 'changed while the retained pair was checked');
  await assert.rejects(pending, /expected release archive.*SHA-256/u);
  fs.copyFileSync(release.archivePath, release.expectedArchive);
  assert.equal(await runtimeAuthority.verifyActiveReleaseFiles(release), undefined);
  fs.writeFileSync(release.archivePath, 'changed since successful verification');
  await assert.rejects(runtimeAuthority.verifyActiveReleaseFiles(release), /active retained release archive verification failed/u);
});

test('active release files reject symlinked expected archives, markers and tree entries', {
  skip: process.platform === 'win32',
}, async (t) => {
  for (const kind of ['archive', 'marker', 'tree']) {
    const release = await activeRelease(t);
    const file = kind === 'archive' ? release.expectedArchive : kind === 'marker'
      ? release.marker : path.join(release.appDirectory, 'payload.txt');
    const original = path.join(release.root, `original-${kind}`);
    fs.renameSync(file, original);
    fs.symlinkSync(original, file);
    await assert.rejects(runtimeAuthority.verifyActiveReleaseFiles(release), /regular no-follow|live tree symlink/u);
  }
});

test('active release files bound the independent archive digest without requiring retained-file mode', {
  skip: process.platform === 'win32',
}, async (t) => {
  const release = await activeRelease(t);
  fs.chmodSync(release.expectedArchive, 0o400);
  assert.equal(await runtimeAuthority.verifyActiveReleaseFiles(release), undefined);
  fs.chmodSync(release.expectedArchive, 0o600);
  fs.truncateSync(release.expectedArchive, 268435457);
  await assert.rejects(runtimeAuthority.verifyActiveReleaseFiles(release), /expected release archive.*byte bound/u);
});

const snapshotCaptures = [
  'protected_runtime_identity=record; active_marker_authority=record; transaction_marker_authority=record',
  'release_store_authority=record; store_reservation_file=; authority_violation=0',
  'recovery_marker="$app_dir/.staging-recovery-required"',
  'validate_staging_compose_contract() { printf reached-external; return 23; }',
];

test('snapshot preserves both initial authority flags and maps every finite tail failure to one', async (t) => {
  const release = await activeRelease(t);
  const operations = ['verify-compose-authority', 'verify-store', 'verify-active-release-files'];
  for (const [index, operation] of operations.entries()) {
    for (const status of [1, 23, 124, 137, 143]) {
      fs.writeFileSync(path.join(release.root, 'bounded-calls'), '');
      const result = activeFilesShell(release, [...snapshotCaptures,
        'run_bounded() {', '  printf "%s\\n" "$4" >> "$trace"',
        `  if [ "$4" = "${operation}" ]; then /bin/bash -c 'exit ${status}'; else return 0; fi`, '}',
        'status=0; verify_active_snapshot "$sha" "$expected_archive" image || status="$?"',
        'printf "status=%s authority=%s\\n" "$status" "$authority_violation"',
      ].join('\n'));
      assert.equal(result.status, 0, result.stderr);
      assert.equal(result.stderr, '');
      assert.equal(result.stdout, `status=1 authority=${index < 2 ? 1 : 0}\n`);
      assert.deepEqual(fs.readFileSync(path.join(release.root, 'bounded-calls'), 'utf8').trimEnd().split('\n'),
        operations.slice(0, index + 1));
    }
  }
});

test('snapshot maps a genuinely signaled finite tail child to one without an authority flag', async (t) => {
  const release = await activeRelease(t);
  const result = activeFilesShell(release, [...snapshotCaptures,
    'run_bounded() {',
    '  case "$4" in verify-compose-authority|verify-store) return 0 ;; esac',
    '  /bin/bash -c \'kill -TERM "$BASHPID"\'',
    '}',
    'status=0; verify_active_snapshot "$sha" "$expected_archive" image || status="$?"',
    'printf "status=%s authority=%s\\n" "$status" "$authority_violation"',
  ].join('\n'));
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stdout, 'status=1 authority=0\n');
});

test('snapshot cannot reach external runtime work after any real active-files failure', async (t) => {
  const run = (release) => activeFilesShell(release, [...snapshotCaptures,
    'run_bounded() { case "$4" in verify-compose-authority|verify-store) return 0 ;; esac; shift; "$@"; }',
    'status=0; verify_active_snapshot "$sha" "$expected_archive" image || status="$?"',
    'printf "status=%s authority=%s\\n" "$status" "$authority_violation"',
  ].join('\n'));
  const valid = await activeRelease(t);
  assert.equal(run(valid).stdout, 'reached-externalstatus=1 authority=0\n');
  for (const stage of ['marker', 'pair', 'archive', 'tree']) {
    const release = await activeRelease(t);
    const file = stage === 'marker' ? release.marker : stage === 'pair' ? `${release.archivePath}.sha256`
      : stage === 'archive' ? release.expectedArchive : path.join(release.appDirectory, 'payload.txt');
    fs.writeFileSync(file, 'corrupted\n');
    const result = run(release);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout, 'status=1 authority=0\n');
    assert.notEqual(result.stderr, '');
  }
});
