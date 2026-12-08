// Ticket28 diagnostic only: unchanged installed readiness, no deploy or rollback.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { constants, writeSync } from 'node:fs';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { HELPER_BUNDLE_FILES, verifyInstalledHelperGeneration } from '../../../scripts/staging-helper-bundle.js';
import { prepareFixture, verifyFixture, startChild } from './ci126-rollback-only.mjs';

const cases = ['ready-first', 'failed-candidate'];
const componentBoundMs = 180_000;
const thisFile = fileURLToPath(import.meta.url);
const repo = fileURLToPath(new URL('../../../', import.meta.url));
const digestOf = (bytes) => createHash('sha256').update(bytes).digest('hex');

// Only rename the installed function's declaration; retain and verify its entire body.
// The delegate gets the original arguments and its status is returned without translation.
export const readinessStatusObserver = [
  'ci137_definition="$(declare -f run_bounded)" || exit 69',
  '[[ "$ci137_definition" == "run_bounded ()"* ]] || exit 69',
  'eval "ci137_original_$ci137_definition"',
  '[ "$(declare -f ci137_original_run_bounded)" = "ci137_original_$ci137_definition" ] || exit 69',
  'unset ci137_definition',
  'run_bounded() {',
  '  local ci137_status=0 ci137_label=other',
  '  case "${2:-}" in curl) ci137_label=curl ;; sleep) ci137_label=interval ;; esac',
  '  ci137_original_run_bounded "$@" || ci137_status="$?"',
  '  printf "%s %s\\n" "$ci137_label" "$ci137_status" >> "$BARRIER_DIR/supervised-statuses" || :',
  '  return "$ci137_status"',
  '}',
].join('\n');

export function reportReadinessRows(status, rows, writeRow = (row) => writeSync(1, `${JSON.stringify(row)}\n`)) {
  try {
    assert.ok(rows.length <= 8);
    for (const row of rows) {
      assert.ok(Buffer.byteLength(JSON.stringify(row)) <= 2048);
      writeRow(row);
    }
  } catch { return status || 1; }
  return status;
}

export async function waitForReadinessChild(child, timeoutMs) {
  let timer;
  try {
    if (child.closed) return child;
    await Promise.race([child.done, new Promise((resolve) => {
      timer = setTimeout(resolve, Math.max(0, timeoutMs));
    })]);
    if (!child.closed) throw Object.assign(new Error('readiness component deadline'), { status: 124 });
    return child;
  } finally { clearTimeout(timer); }
}

function requireSettled(child, expectedStatus) {
  const status = !child.closed ? 124
    : child.signal ? 128 + (os.constants.signals[child.signal] ?? 0)
      : Number.isInteger(child.status) && child.status >= 0 && child.status <= 255 ? child.status : 1;
  if (status !== expectedStatus || child.spawnError || child.overflow || !child.exited) {
    throw Object.assign(new Error('readiness component failed'), { status: status || 1 });
  }
}

export function readReadinessObservation(child, caseName, proof, supervisedStatuses) {
  assert.ok(cases.includes(caseName));
  const expected = caseName === 'ready-first' ? { status: 0, curl: 1, interval: 0 }
    : { status: 1, curl: 60, interval: 59 };
  requireSettled(child, expected.status);
  assert.equal(typeof supervisedStatuses, 'string');
  assert.ok(Buffer.byteLength(supervisedStatuses) <= 2048 && supervisedStatuses.endsWith('\n'));
  const statuses = supervisedStatuses.slice(0, -1).split('\n').map((line) => {
    const status = /^(other|curl|interval) (0|[1-9][0-9]{0,2})$/u.exec(line);
    assert.ok(status && Number(status[2]) <= 255);
    return { operation: status[1], status: Number(status[2]) };
  });
  const unexpected = statuses.filter((row) => row.status !== (row.operation === 'curl' ? expected.status : 0));
  if (unexpected.length) {
    throw Object.assign(new Error('unexpected supervised readiness status'), {
      status: unexpected.some((row) => row.status === 124) ? 124 : unexpected[0].status || 1,
    });
  }
  const expectedStatuses = caseName === 'ready-first' ? 'other 0\nother 0\ncurl 0\n'
    : `other 0\nother 0\n${'curl 1\ninterval 0\n'.repeat(59)}curl 1\n`;
  assert.equal(supervisedStatuses, expectedStatuses);
  assert.equal(child.stderr.toString('utf8'), '');
  assert.ok(child.stdout.length <= 256);
  const match = /^readiness (ready-first|failed-candidate) ([0-9]+\.[0-9]+) ([0-9]+\.[0-9]+) ([01])\n$/u.exec(child.stdout.toString('utf8'));
  assert.ok(match);
  assert.equal(match[1], caseName);
  assert.equal(Number(match[4]), expected.status);
  assert.deepEqual(proof, { curl: expected.curl, interval: expected.interval,
    argumentsVerified: true, stateVerified: true });
  const elapsed = (Number(match[3]) - Number(match[2])) * 1000;
  assert.ok(Number.isFinite(elapsed) && elapsed >= 0 && elapsed <= componentBoundMs);
  return { event: 'readiness', case: caseName, source: 'chain',
    elapsed_ms: +elapsed.toFixed(2), status: expected.status, curl_calls: proof.curl, interval_calls: proof.interval,
    child_settled: true, state: 'verified-candidate', supervised_statuses: 'verified' };
}

// Internal module entry only; the CLI has no owner mode or configurable paths.
export async function readinessOwner() {
  const root = process.env.CI137_ROOT;
  const digest = process.env.CI137_BUNDLE;
  const caseName = process.env.CI137_CASE;
  assert.match(root, /^\/tmp\/easyboost-ci126-rollback-[a-zA-Z0-9]+$/u);
  assert.match(digest, /^[a-f0-9]{64}$/u);
  assert.ok(cases.includes(caseName));
  const generation = path.join(root, 'helpers', 'generations', digest);
  const { runSupervisedCommand, readLinuxProcessStartTime } = await import(`${generation}/staging-command-supervisor.js`);
  return runSupervisedCommand({
    command: '/bin/bash', args: ['--noprofile', '--norc', '-c', [
      'set -Eeuo pipefail; umask 077',
      '[ -n "$EASYBOOST_STAGING_NODE_CHAIN_AUTHORITY" ] || exit 69',
      'source "$1" || exit',
      '[ -n "$staging_node_chain_authority" ] || exit 69',
      'app_dir="$2/app"; env_file="$app_dir/.env.staging"',
      'release_store="$app_dir/rollbacks/releases"; lock_file="$app_dir/.staging-release.lock"',
      'recovery_marker="$app_dir/.staging-recovery-required"',
      // Real protected state binding is deliberately outside readiness timing.
      'bind_release_runtime_authority || exit',
      readinessStatusObserver,
      'started="$EPOCHREALTIME"',
      'status=0; wait_for_readiness || status="$?"',
      'finished="$EPOCHREALTIME"',
      'printf "readiness %s %s %s %s\\n" "$CI137_CASE" "$started" "$finished" "$status"',
      'exit "$status"',
    ].join('\n'), 'ci137-readiness', path.join(generation, 'staging-release-common.sh'), root],
    timeoutMs: componentBoundMs, parentPid: process.pid,
    parentStartTime: readLinuxProcessStartTime(process.pid),
    posixControlRoot: path.join(root, `outer-controls-${caseName}`),
  });
}

async function boundedPrivateText(file) {
  const before = await fs.lstat(file);
  assert.ok(before.isFile() && !before.isSymbolicLink() && before.nlink === 1 && before.size <= 2048);
  assert.equal(before.uid, process.getuid());
  assert.equal(before.mode & 0o7777, 0o600);
  const opened = await fs.open(file, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const stat = await opened.stat();
    assert.equal(`${stat.dev}:${stat.ino}`, `${before.dev}:${before.ino}`);
    const bytes = Buffer.alloc(2049);
    const { bytesRead } = await opened.read(bytes, 0, bytes.length, 0);
    assert.equal(bytesRead, before.size);
    const after = await opened.stat();
    assert.equal(after.size, before.size);
    assert.equal(after.mtimeMs, before.mtimeMs);
    return bytes.subarray(0, bytesRead).toString('utf8');
  } finally { await opened.close(); }
}

export async function prepareReadinessFixture(root) {
  const fixture = await prepareFixture(root);
  await verifyFixture(fixture);
  const { bin, factories } = fixture;
  // ci133's exact candidate predicate and return behavior; observations add no waits.
  await fs.writeFile(path.join(bin, 'curl'), `#!/bin/bash
set -eu
count=0; [ ! -f "$BARRIER_DIR/curl-count" ] || count="$(cat "$BARRIER_DIR/curl-count")"; count=$((count+1)); echo "$count" > "$BARRIER_DIR/curl-count"
if [ "$#" = 6 ] && [ "$*" = '--connect-timeout 3 --max-time 5 -fsS http://127.0.0.1:3001/health/ready' ]; then printf 'curl\\n' >> "$BARRIER_DIR/calls"; else printf 'invalid-curl\\n' >> "$BARRIER_DIR/calls"; fi
if [ "\${FAIL_CANDIDATE_READY:-0}" = 1 ] && grep -Fqx '${factories.candidateImageId}' "$IMAGE_STATE"; then exit 1; fi
exit 0
`);
  await fs.writeFile(path.join(bin, 'sleep'), `#!/bin/bash
if [ "$#" = 1 ] && [ "$1" = 2 ]; then printf 'interval\\n' >> "$BARRIER_DIR/calls"; else printf 'invalid-interval\\n' >> "$BARRIER_DIR/calls"; fi
exit 0
`);
  for (const caseName of cases) {
    const directory = path.join(root, `observations-${caseName}`);
    await fs.mkdir(directory, { mode: 0o700 });
    await fs.writeFile(path.join(directory, 'curl-count'), '0\n', { flag: 'wx', mode: 0o600 });
    await fs.writeFile(path.join(directory, 'calls'), '', { flag: 'wx', mode: 0o600 });
    await fs.writeFile(path.join(directory, 'supervised-statuses'), '', { flag: 'wx', mode: 0o600 });
  }
  return fixture;
}

async function baseline() {
  const deadline = performance.now() + 240_000;
  let stage = 'prepare';
  let fixtureRoot;
  const failure = (status) => reportReadinessRows(status, [{ event: 'readiness-component-failed', stage, status,
    fixture_retained: Boolean(fixtureRoot), cleanup: 'disposable-container-lifecycle' }]);
  // A stalled filesystem/child cannot keep the disposable container alive indefinitely.
  // Do not signal by numeric PID or remove a possibly live private fixture.
  const watchdog = setTimeout(() => process.exit(failure(124)), 240_000);
  try {
    assert.equal(path.resolve(process.cwd()), path.resolve(repo));
    fixtureRoot = await fs.mkdtemp('/tmp/easyboost-ci126-rollback-');
    const fixture = await prepareReadinessFixture(fixtureRoot);
    const { root, bin, factories } = fixture;
    const prepared = await factories.prepareInstaller(root, bin);
    const environment = { PATH: `${bin}:${prepared.nodeDirectory}:/usr/bin:/bin`,
      LANG: 'C', LC_ALL: 'C', HOME: root, TMPDIR: root, STAGING_HELPER_ALLOWED_PREFIX: root };
    async function run(command, args, env = environment) {
      const remaining = Math.floor(deadline - performance.now());
      if (remaining <= 0) throw Object.assign(new Error('readiness component deadline'), { status: 124 });
      return waitForReadinessChild(startChild(command, args, env), remaining);
    }
    stage = 'install';
    const helperRoot = path.join(root, 'helpers');
    const installed = await run(path.join(prepared.nodeDirectory, 'node'), [
      path.join(root, 'helper-installer-source', 'staging-helper-bundle.js'), 'install',
      path.join(root, 'helper-installer-source'), helperRoot, path.join(root, 'sbin'),
    ]);
    requireSettled(installed, 0);
    assert.equal(installed.stderr.toString('utf8'), '');
    assert.ok(installed.stdout.length <= 8192);
    const digest = /staging_helper_bundle_sha256=([a-f0-9]{64})/u.exec(installed.stdout.toString('utf8'))?.[1];
    assert.ok(digest);
    assert.equal(await fs.readFile(path.join(helperRoot, 'current'), 'utf8'), `${digest}\n`);
    const generation = path.join(helperRoot, 'generations', digest);
    await verifyInstalledHelperGeneration({ generationDirectory: generation, expectedDigest: digest });
    for (const file of HELPER_BUNDLE_FILES) {
      if (file === 'staging-helper-bundle.js') continue; // existing trusted-command-directory fixture binding
      assert.deepEqual(await fs.readFile(path.join(generation, file)), await fs.readFile(path.join(repo, 'scripts', file)));
    }
    const authorities = await fs.readdir(path.join(helperRoot, 'node-authorities'));
    assert.equal(authorities.length, 1);
    const privateNode = path.join(helperRoot, 'node-authorities', authorities[0], 'node');
    const sourceNode = path.join(prepared.nodeDirectory, 'node');
    assert.equal(await fs.realpath(privateNode), privateNode);
    const installedIdentity = await fs.lstat(privateNode);
    const sourceIdentity = await fs.lstat(sourceNode);
    assert.ok(sourceIdentity.isFile() && !sourceIdentity.isSymbolicLink());
    assert.equal(sourceIdentity.uid, process.getuid());
    assert.equal(sourceIdentity.nlink, 1);
    assert.notEqual(`${installedIdentity.dev}:${installedIdentity.ino}`, `${sourceIdentity.dev}:${sourceIdentity.ino}`);
    const nodeDigest = digestOf(await fs.readFile(privateNode));
    assert.equal(nodeDigest, digestOf(await fs.readFile(sourceNode)));
    // The settled installer's independent input is the same owned retirement as ci131.
    assert.equal(path.dirname(sourceNode), path.join(root, 'node-authority'));
    await fs.unlink(sourceNode);
    await fs.rmdir(prepared.nodeDirectory);
    const shell = 'exec 9<"$CI137_NODE"\n'
      + 'export EASYBOOST_STAGING_NODE_AUTHORITY="easyboost-staging-node-authority-v1:9:$$:$CI137_NODE_DIGEST"\n'
      + 'exec "/proc/$$/fd/9" "$@"';
    const fixedOwner = `import { readinessOwner } from ${JSON.stringify(import.meta.url)}; process.exitCode = await readinessOwner();`;
    const rows = [];
    for (const caseName of cases) {
      stage = caseName;
      const observations = path.join(root, `observations-${caseName}`);
      const child = await run('/bin/bash', ['--noprofile', '--norc', '-c', shell,
        'ci137-readiness', '--input-type=module', '-e', fixedOwner], {
        ...environment, CI137_ROOT: root, CI137_BUNDLE: digest, CI137_CASE: caseName,
        CI137_NODE: privateNode, CI137_NODE_DIGEST: nodeDigest,
        BARRIER_DIR: observations, IMAGE_STATE: fixture.imageState,
        FAIL_CANDIDATE_READY: caseName === 'failed-candidate' ? '1' : '0',
      });
      // Preserve child failures before auxiliary reads can obscure their original status.
      requireSettled(child, caseName === 'ready-first' ? 0 : 1);
      const count = await boundedPrivateText(path.join(observations, 'curl-count'));
      assert.match(count, /^(?:[1-9]|[1-5][0-9]|60)\n$/u);
      const calls = await boundedPrivateText(path.join(observations, 'calls'));
      const supervisedStatuses = await boundedPrivateText(path.join(observations, 'supervised-statuses'));
      const expectedCalls = caseName === 'ready-first' ? 'curl\n' : `${'curl\ninterval\n'.repeat(59)}curl\n`;
      await verifyFixture(fixture);
      rows.push(readReadinessObservation(child, caseName, {
        curl: Number(count.trim()), interval: calls.split('\n').filter((call) => call === 'interval').length,
        argumentsVerified: calls === expectedCalls, stateVerified: true,
      }, supervisedStatuses));
    }
    stage = 'provenance';
    await verifyInstalledHelperGeneration({ generationDirectory: generation, expectedDigest: digest });
    rows.push({ event: 'readiness-provenance', node_version: process.version,
      node_bytes: installedIdentity.size, node_sha256: nodeDigest, installed_bundle_sha256: digest,
      common_sha256: digestOf(await fs.readFile(path.join(generation, 'staging-release-common.sh'))),
      authority_sha256: digestOf(await fs.readFile(path.join(generation, 'staging-runtime-authority.js'))),
      supervisor_sha256: digestOf(await fs.readFile(path.join(generation, 'staging-command-supervisor.js'))),
      verified_helper_files: HELPER_BUNDLE_FILES.length - 1, status: 0 });
    rows.push({ event: 'readiness-component-only', status: 0, fixture_retained: true,
      cleanup: 'disposable-container-lifecycle' });
    return reportReadinessRows(0, rows);
  } catch (error) {
    return failure(Number.isInteger(error.status) && error.status > 0 && error.status <= 255 ? error.status : 1);
  } finally { clearTimeout(watchdog); }
}

if (process.argv[1] && path.resolve(process.argv[1]) === thisFile) {
  if (process.argv.length !== 2) {
    process.exitCode = reportReadinessRows(64, [{ event: 'invalid-invocation', status: 64 }]);
  } else if (process.platform !== 'linux') {
    process.exitCode = reportReadinessRows(69, [{ event: 'linux-required', status: 69 }]);
  } else {
    // Container lifecycle retires uncertain descendants after the fixed deadline.
    process.exit(await baseline());
  }
}
