// Tickets29/30 diagnostic only: exact old/composed installed snapshot prefixes, no deployment.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { constants, writeSync } from 'node:fs';
import { HELPER_BUNDLE_FILES, verifyInstalledHelperGeneration } from '../../../scripts/staging-helper-bundle.js';
import { startChild, verifyFixture } from './ci126-rollback-only.mjs';
import { prepareReadinessFixture, waitForReadinessChild as waitForSnapshotChild } from './ci137-readiness-timing.mjs';
export { waitForSnapshotChild };

const prefixGroups = [['compose-authority'], ['store'], ['marker'], ['pair'], ['archive-sha'], ['tree']];
const composedPrefixGroups = [['compose-authority'], ['store'], ['active-files']];
// Pipe participants can settle in either order; the next sequential check waits for both.
const fullGroups = [...prefixGroups, ['compose-authority'], ['image'], ['readlink'],
  ['compose', 'compose-contract'], ['image'], ['image'], ['compose-authority'], ['compose'], ['inspect'],
  ['image'], ['postgres-ps'], ['inspect', 'postgres-container'], ['volume', 'postgres-runtime'],
  ['runtime'], ['port'], ['curl'], ['marker-identity'], ['store']];
const cases = ['full', 'prefix'];
const componentBoundMs = 180_000;
const thisFile = fileURLToPath(import.meta.url);
const repo = fileURLToPath(new URL('../../../', import.meta.url));
const digestOf = (bytes) => createHash('sha256').update(bytes).digest('hex');

function snapshotSource(common) {
  const declaration = 'verify_active_snapshot() {\n';
  assert.equal(common.split(declaration).length, 2);
  const start = common.indexOf(declaration);
  const end = common.indexOf('\n}\n', start);
  assert.ok(start > 0 && end > start);
  const full = common.slice(start, end + 3);
  const split = '  compose_file="$app_dir/compose.staging.yml"\n';
  assert.equal(full.split(split).length, 2);
  const prefix = full.slice(0, full.indexOf(split));
  const expected = [
    declaration.trimEnd(),
    '  local expected_sha="$1" expected_archive="$2" expected_image="$3" marker',
    '  reverify_compose_authority || return 1',
    '  reverify_release_store_identity || return 1',
    '  marker="$(read_exact_sha_marker "$app_dir/.release-sha256" \'active release marker\')" \\',
    '    || return 1',
    '  [ "$marker" = "$expected_sha" ] || return 1',
    '  verify_release_pair "$expected_sha" \'active\' || return 1',
    '  [ "$(sha256_file "$expected_archive")" = "$expected_sha" ] || return 1',
    '  run_tree_verify "$expected_archive" "$app_dir" || return 1', '',
  ].join('\n');
  const composed = [
    declaration.trimEnd(),
    '  local expected_sha="$1" expected_archive="$2" expected_image="$3"',
    '  reverify_compose_authority || return 1',
    '  reverify_release_store_identity || return 1',
    '  verify_active_release_files "$expected_sha" "$expected_archive" || return 1', '',
  ].join('\n');
  if (prefix !== expected) {
    assert.equal(prefix, composed);
    const wrapperDeclaration = 'verify_active_release_files() {\n';
    assert.equal(common.split(wrapperDeclaration).length, 2);
    const wrapperStart = common.indexOf(wrapperDeclaration);
    const wrapperEnd = common.indexOf('\n}\n', wrapperStart);
    assert.equal(common.slice(wrapperStart, wrapperEnd + 3), [
      wrapperDeclaration.trimEnd(),
      '  run_bounded "$COMMAND_SECONDS" node "$runtime_authority_tool" verify-active-release-files \\',
      '    "$app_dir" "$release_store" "$1" "$2"', '}', '',
    ].join('\n'));
  }
  // The emitted body is from the verified installed source; only name and closing brace are new.
  return { prefix: `${prefix.replace(declaration, 'ci138_file_prefix() {\n')}}\n`,
    groups: prefix === expected ? prefixGroups : composedPrefixGroups };
}

export function buildSnapshotPrefix(common) {
  return snapshotSource(common).prefix;
}

// One observation-only append after every exact original bounded command. No status translation.
export const snapshotStatusObserver = [
  'ci138_definition="$(declare -f run_bounded)" || exit 69',
  '[[ "$ci138_definition" == "run_bounded ()"* ]] || exit 69',
  'eval "ci138_original_$ci138_definition"',
  '[ "$(declare -f ci138_original_run_bounded)" = "ci138_original_$ci138_definition" ] || exit 69',
  'unset ci138_definition',
  'run_bounded() {',
  '  local ci138_status=0 ci138_label=other',
  '  case "${2:-}" in',
  '    node) case "${3##*/}:${4:-}" in',
  '      staging-runtime-authority.js:verify-compose-authority) ci138_label=compose-authority ;;',
  '      staging-runtime-authority.js:verify-store) ci138_label=store ;;',
  '      staging-runtime-authority.js:read-sha) ci138_label=marker ;;',
  '      staging-runtime-authority.js:verify-release-pair) ci138_label=pair ;;',
  '      staging-runtime-authority.js:verify-active-release-files) ci138_label=active-files ;;',
  '      staging-runtime-authority.js:verify-runtime) ci138_label=runtime ;;',
  '      staging-runtime-authority.js:read-env-port) ci138_label=port ;;',
  '      staging-runtime-authority.js:verify-optional-file) ci138_label=marker-identity ;;',
  '      staging-runtime-authority.js:capture-postgres-container) ci138_label=postgres-container ;;',
  '      staging-runtime-authority.js:complete-postgres-runtime) ci138_label=postgres-runtime ;;',
  '      staging-release-archive.js:verify-tree) ci138_label=tree ;;',
  '      verify-staging-compose.js:*) ci138_label=compose-contract ;;',
  '    esac ;;',
  '    docker) case "${3:-}" in',
  '      image) ci138_label=image ;; compose) ci138_label=compose ;; inspect) ci138_label=inspect ;;',
  '      ps) ci138_label=postgres-ps ;; volume) ci138_label=volume ;;',
  '    esac ;;',
  '    sha256sum) ci138_label=archive-sha ;; readlink) ci138_label=readlink ;; curl) ci138_label=curl ;;',
  '  esac',
  '  ci138_original_run_bounded "$@" || ci138_status="$?"',
  '  printf "%s %s %s\\n" "$iteration" "$ci138_label" "$ci138_status" >> "$CI138_OBSERVATIONS/supervised-statuses" || :',
  '  return "$ci138_status"',
  '}',
].join('\n');

export function reportSnapshotRows(status, rows, writeRow = (row) => writeSync(1, `${JSON.stringify(row)}\n`)) {
  try {
    assert.ok(rows.length <= 8);
    for (const row of rows) assert.ok(Buffer.byteLength(JSON.stringify(row)) <= 2048);
    for (const row of rows) writeRow(row);
  } catch { return status || 1; }
  return status;
}

function requireSettled(child) {
  const status = !child.closed ? 124 : child.signal ? 128 + (os.constants.signals[child.signal] ?? 0)
    : Number.isInteger(child.status) && child.status >= 0 && child.status <= 255 ? child.status : 1;
  if (status || !child.exited || child.spawnError || child.overflow) {
    throw Object.assign(new Error('snapshot child failed'), { status: status || 1 });
  }
}

function requireNoObservedFailure(trace) {
  if (typeof trace !== 'string') return;
  // This failure-only scan is capped before strict shape checks: malformed or oversized
  // auxiliary output must not replace an already recognizable inner23/124 with generic1.
  const bounded = Buffer.from(trace.slice(0, 4096)).subarray(0, 4096).toString('utf8');
  const labels = [...fullGroups.flat(), 'active-files', 'other'];
  let status = 0;
  for (const line of bounded.split('\n').slice(0, -1)) {
    const match = /^[1-3] ([a-z-]+) ([1-9][0-9]{0,2})$/u.exec(line);
    if (match && labels.includes(match[1]) && Number(match[2]) <= 255) {
      const observed = Number(match[2]);
      if (!status || observed === 124) status = observed;
    }
  }
  if (status) throw Object.assign(new Error('unexpected supervised snapshot status'), { status });
}

export function readSnapshotObservation(child, caseName, proof, trace, common) {
  assert.ok(cases.includes(caseName));
  // A genuine outer failure has priority over missing/malformed auxiliary observations.
  if (child.status !== 0 && child.status !== 1 || !child.closed || child.signal) requireSettled(child);
  requireNoObservedFailure(trace);
  assert.equal(typeof trace, 'string');
  assert.ok(Buffer.byteLength(trace) <= 4096 && trace.endsWith('\n'));
  const statuses = trace.slice(0, -1).split('\n').map((line) => {
    const match = /^([1-3]) ([a-z-]+) (0|[1-9][0-9]{0,2})$/u.exec(line);
    assert.ok(match && Number(match[3]) <= 255);
    assert.ok([...fullGroups.flat(), 'active-files'].includes(match[2]));
    return { iteration: Number(match[1]), operation: match[2], status: Number(match[3]) };
  });
  const failed = statuses.filter((row) => row.status !== 0);
  if (failed.length) throw Object.assign(new Error('unexpected supervised snapshot status'), {
    status: failed.some((row) => row.status === 124) ? 124 : failed[0].status,
  });
  requireSettled(child);
  assert.equal(child.stderr.toString('utf8'), '');
  assert.ok(child.stdout.length <= 1024);
  assert.deepEqual(proof, { stateVerified: true, sourceVerified: true, argumentsVerified: true, readyCalls: caseName === 'full' ? 3 : 0 });
  // Actual measurement always supplies the verified installed source. Omitted source retains
  // the original finite result contract; it can never accept the composed command sequence.
  const selectedPrefix = common === undefined ? prefixGroups : snapshotSource(common).groups;
  const groups = caseName === 'full'
    ? [...selectedPrefix, ...fullGroups.slice(prefixGroups.length)] : selectedPrefix;
  let cursor = 0;
  for (const iteration of [1, 2, 3]) {
    for (const group of groups) {
      const observed = statuses.slice(cursor, cursor + group.length);
      assert.ok(observed.every((row) => row.iteration === iteration));
      assert.deepEqual(observed.map((row) => row.operation).sort(), [...group].sort());
      cursor += group.length;
    }
  }
  assert.equal(statuses.length, cursor);
  const output = child.stdout.toString('utf8');
  assert.ok(output.endsWith('\n'));
  const lines = output.slice(0, -1).split('\n');
  assert.equal(lines.length, 3);
  return lines.map((line, index) => {
    const match = /^snapshot (full|prefix) ([1-3]) ([0-9]+\.[0-9]+) ([0-9]+\.[0-9]+) 0$/u.exec(line);
    assert.ok(match);
    assert.equal(match[1], caseName);
    assert.equal(Number(match[2]), index + 1);
    const elapsed = (Number(match[4]) - Number(match[3])) * 1000;
    assert.ok(Number.isFinite(elapsed) && elapsed >= 0 && elapsed <= componentBoundMs);
    return { event: 'snapshot', case: caseName, iteration: index + 1, source: 'chain',
      elapsed_ms: +elapsed.toFixed(2), status: 0,
      child_settled: true, state: 'verified-candidate', supervised_statuses: 'verified',
      supervised_calls: groups.flat().length, ready_calls: caseName === 'full' ? 1 : 0 };
  });
}

// Internal entry for the fixed descriptor bootstrap, never a configurable CLI mode.
export async function snapshotOwner() {
  const root = process.env.CI138_ROOT;
  const digest = process.env.CI138_BUNDLE;
  const caseName = process.env.CI138_CASE;
  assert.match(root, /^\/tmp\/easyboost-ci126-rollback-[a-zA-Z0-9]+$/u);
  assert.match(digest, /^[a-f0-9]{64}$/u);
  assert.match(process.env.CI138_SHA, /^[a-f0-9]{64}$/u);
  assert.match(process.env.CI138_IMAGE, /^sha256:[a-f0-9]{64}$/u);
  assert.ok(cases.includes(caseName));
  const generation = path.join(root, 'helpers', 'generations', digest);
  const common = path.join(generation, 'staging-release-common.sh');
  const prefix = buildSnapshotPrefix(await fs.readFile(common, 'utf8'));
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
      // All real runtime/store/PostgreSQL authority capture precedes every timestamp.
      'bind_release_runtime_authority || exit',
      'capture_release_store_identity || exit',
      'capture_running_postgres_authority || exit',
      prefix, snapshotStatusObserver,
      'for iteration in 1 2 3; do',
      '  started="$EPOCHREALTIME"',
      '  status=0',
      '  case "$CI138_CASE" in',
      '    full) verify_active_snapshot "$CI138_SHA" "$2/candidate.tar.gz" "$CI138_IMAGE" || status="$?" ;;',
      '    prefix) ci138_file_prefix "$CI138_SHA" "$2/candidate.tar.gz" "$CI138_IMAGE" || status="$?" ;;',
      '  esac',
      '  finished="$EPOCHREALTIME"',
      '  printf "snapshot %s %s %s %s %s\\n" "$CI138_CASE" "$iteration" "$started" "$finished" "$status"',
      '  [ "$status" = 0 ] || exit "$status"',
      'done',
    ].join('\n'), 'ci138-snapshot', common, root],
    timeoutMs: componentBoundMs, parentPid: process.pid,
    parentStartTime: readLinuxProcessStartTime(process.pid),
    posixControlRoot: path.join(root, `outer-controls-${caseName}`),
  });
}

async function boundedPrivateText(file, retainObservedFailure = false) {
  const before = await fs.lstat(file);
  assert.ok(before.isFile() && !before.isSymbolicLink() && before.nlink === 1);
  assert.equal(before.uid, process.getuid());
  assert.equal(before.mode & 0o7777, 0o600);
  const opened = await fs.open(file, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const stat = await opened.stat();
    assert.equal(`${stat.dev}:${stat.ino}`, `${before.dev}:${before.ino}`);
    const bytes = Buffer.alloc(4097);
    const { bytesRead } = await opened.read(bytes, 0, bytes.length, 0);
    if (retainObservedFailure) requireNoObservedFailure(bytes.subarray(0, Math.min(bytesRead, 4096)).toString('utf8'));
    assert.ok(before.size <= 4096);
    assert.equal(bytesRead, before.size);
    const after = await opened.stat();
    assert.equal(after.size, before.size);
    assert.equal(after.mtimeMs, before.mtimeMs);
    return bytes.subarray(0, bytesRead).toString('utf8');
  } finally { await opened.close(); }
}

async function fixtureIdentity(fixture) {
  const { app, current, candidate } = fixture;
  const entries = ['', '.dockerignore', 'Dockerfile', 'candidate.txt', 'compose.staging.yml',
    '.env.staging', '.release-sha256', '.staging-release.lock', 'backups', `backups/${fixture.backup}`,
    'rollbacks', 'rollbacks/releases', ...[current, candidate].flatMap((release) => [
      `rollbacks/releases/release-${release.sha}.tar.gz`, `rollbacks/releases/release-${release.sha}.tar.gz.sha256`,
    ])].map((entry) => path.join(app, entry));
  entries.push(current.archive, candidate.archive, fixture.imageState, fixture.containerState);
  return Promise.all(entries.map(async (entry) => {
    const stat = await fs.lstat(entry);
    return [stat.dev, stat.ino, stat.mode, stat.uid, stat.gid, stat.nlink, stat.size, stat.mtimeMs, stat.ctimeMs];
  }));
}

async function baseline() {
  const lifetimeMs = 420_000;
  const deadline = performance.now() + lifetimeMs;
  let stage = 'prepare';
  let fixtureRoot;
  const failure = (status) => reportSnapshotRows(status, [{ event: 'snapshot-component-failed', stage, status,
    fixture_retained: Boolean(fixtureRoot), cleanup: 'disposable-container-lifecycle' }]);
  const watchdog = setTimeout(() => process.exit(failure(124)), lifetimeMs);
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
      if (remaining <= 0) throw Object.assign(new Error('snapshot component deadline'), { status: 124 });
      return waitForSnapshotChild(startChild(command, args, env), remaining);
    }
    stage = 'install';
    const helperRoot = path.join(root, 'helpers');
    const installed = await run(path.join(prepared.nodeDirectory, 'node'), [
      path.join(root, 'helper-installer-source', 'staging-helper-bundle.js'), 'install',
      path.join(root, 'helper-installer-source'), helperRoot, path.join(root, 'sbin'),
    ]);
    requireSettled(installed);
    assert.equal(installed.stderr.toString('utf8'), '');
    assert.ok(installed.stdout.length <= 8192);
    const digest = /staging_helper_bundle_sha256=([a-f0-9]{64})/u.exec(installed.stdout.toString('utf8'))?.[1];
    assert.ok(digest);
    assert.equal(await fs.readFile(path.join(helperRoot, 'current'), 'utf8'), `${digest}\n`);
    const generation = path.join(helperRoot, 'generations', digest);
    const systemPath = '/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin';
    const sourceDigests = {};
    async function verifySources() {
      await verifyInstalledHelperGeneration({ generationDirectory: generation, expectedDigest: digest });
      for (const file of HELPER_BUNDLE_FILES) {
        const source = await fs.readFile(path.join(repo, 'scripts', file));
        const bytes = await fs.readFile(path.join(generation, file));
        if (file === 'staging-helper-bundle.js') {
          const declaration = `const TRUSTED_SHELL_PATH = '${systemPath}';`;
          assert.equal(source.toString('utf8').split(declaration).length, 2);
          assert.equal(bytes.toString('utf8'), source.toString('utf8').replace(declaration,
            `const TRUSTED_SHELL_PATH = ${JSON.stringify(`${bin}:${systemPath}`)};`));
        } else assert.deepEqual(bytes, source);
        const sourceDigest = digestOf(source);
        if (sourceDigests[file]) assert.equal(sourceDigest, sourceDigests[file]);
        sourceDigests[file] = sourceDigest;
      }
    }
    await verifySources();
    const commonSource = await fs.readFile(path.join(generation, 'staging-release-common.sh'), 'utf8');
    const prefix = buildSnapshotPrefix(commonSource);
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
    // Retire only the settled installer's independently copied, verified input; no benchmark cleanup.
    assert.equal(path.dirname(sourceNode), path.join(root, 'node-authority'));
    await fs.unlink(sourceNode);
    await fs.rmdir(prepared.nodeDirectory);
    await verifyFixture(fixture);
    const stateBefore = await fixtureIdentity(fixture);
    const shell = 'exec 9<"$CI138_NODE"\n'
      + 'export EASYBOOST_STAGING_NODE_AUTHORITY="easyboost-staging-node-authority-v1:9:$$:$CI138_NODE_DIGEST"\n'
      + 'exec "/proc/$$/fd/9" "$@"';
    const fixedOwner = `import { snapshotOwner } from ${JSON.stringify(import.meta.url)}; process.exitCode = await snapshotOwner();`;
    const rows = [];
    for (const caseName of cases) {
      stage = caseName;
      const observations = path.join(root, `snapshot-${caseName}`);
      await fs.mkdir(observations, { mode: 0o700 });
      for (const [name, contents] of [['supervised-statuses', ''], ['curl-count', '0\n'], ['calls', '']]) {
        await fs.writeFile(path.join(observations, name), contents, { flag: 'wx', mode: 0o600 });
      }
      await verifyFixture(fixture);
      await verifySources();
      const child = await run('/bin/bash', ['--noprofile', '--norc', '-c', shell,
        'ci138-snapshot', '--input-type=module', '-e', fixedOwner], {
        ...environment, CI138_ROOT: root, CI138_BUNDLE: digest, CI138_CASE: caseName,
        CI138_SHA: fixture.candidate.sha, CI138_IMAGE: factories.candidateImageId,
        CI138_NODE: privateNode, CI138_NODE_DIGEST: nodeDigest, CI138_OBSERVATIONS: observations,
        BARRIER_DIR: observations, IMAGE_STATE: fixture.imageState, CONTAINER_STATE: fixture.containerState,
        RELEASE_STATE: fixture.releaseState, RESOLVED_COMPOSE_JSON: JSON.stringify(factories.approvedComposeModel(fixture.app)),
      });
      if (child.status !== 0 && child.status !== 1 || !child.closed || child.signal) requireSettled(child);
      const trace = await boundedPrivateText(path.join(observations, 'supervised-statuses'), true);
      // Preserve folded inner failures before state/readiness proof or reporting can obscure them.
      const observation = readSnapshotObservation(child, caseName, { stateVerified: true,
        sourceVerified: true, argumentsVerified: true, readyCalls: caseName === 'full' ? 3 : 0 }, trace, commonSource);
      assert.equal(await boundedPrivateText(path.join(observations, 'curl-count')), caseName === 'full' ? '3\n' : '0\n');
      assert.equal(await boundedPrivateText(path.join(observations, 'calls')), caseName === 'full' ? 'curl\ncurl\ncurl\n' : '');
      await verifyFixture(fixture);
      assert.deepEqual(await fixtureIdentity(fixture), stateBefore);
      await verifySources();
      rows.push(...observation);
    }
    stage = 'provenance';
    rows.push({ event: 'snapshot-provenance', node_version: process.version,
      node_bytes: installedIdentity.size, node_sha256: nodeDigest, installed_bundle_sha256: digest,
      common_sha256: sourceDigests['staging-release-common.sh'],
      authority_sha256: sourceDigests['staging-runtime-authority.js'],
      supervisor_sha256: sourceDigests['staging-command-supervisor.js'],
      prefix_sha256: digestOf(prefix), source_closure_sha256: digestOf(JSON.stringify(sourceDigests)),
      verified_helper_files: HELPER_BUNDLE_FILES.length - 1, trusted_binding: 'exact-only-difference', status: 0 });
    rows.push({ event: 'snapshot-component-only', status: 0, fixture_retained: true,
      cleanup: 'disposable-container-lifecycle', observation: 'one-append-per-supervised-completion',
      authority_capture: 'outside-timing', metadata: 'unchanged-before-after' });
    return reportSnapshotRows(0, rows);
  } catch (error) {
    return failure(Number.isInteger(error.status) && error.status > 0 && error.status <= 255 ? error.status : 1);
  } finally { clearTimeout(watchdog); }
}

if (process.argv[1] && path.resolve(process.argv[1]) === thisFile) {
  if (process.argv.length !== 2) {
    process.exitCode = reportSnapshotRows(64, [{ event: 'invalid-invocation', status: 64 }]);
  } else if (process.platform !== 'linux') {
    process.exitCode = reportSnapshotRows(69, [{ event: 'linux-required', status: 69 }]);
  } else process.exit(await baseline());
}
