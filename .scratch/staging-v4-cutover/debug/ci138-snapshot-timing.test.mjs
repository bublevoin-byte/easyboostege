import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { startChild } from './ci126-rollback-only.mjs';
import { buildSnapshotPrefix, snapshotStatusObserver, readSnapshotObservation,
  reportSnapshotRows, waitForSnapshotChild } from './ci138-snapshot-timing.mjs';

const prefixStatuses = 'compose-authority 0\nstore 0\nmarker 0\npair 0\narchive-sha 0\ntree 0\n';
const prefixTrace = [1, 2, 3].map((iteration) => prefixStatuses.trimEnd().split('\n').map((line) => `${iteration} ${line}`).join('\n')).join('\n') + '\n';
const proof = { stateVerified: true, sourceVerified: true, argumentsVerified: true, readyCalls: 0 };
const fullStatuses = prefixStatuses + 'compose-authority 0\nimage 0\nreadlink 0\ncompose 0\ncompose-contract 0\nimage 0\nimage 0\ncompose-authority 0\ncompose 0\ninspect 0\nimage 0\npostgres-ps 0\ninspect 0\npostgres-container 0\nvolume 0\npostgres-runtime 0\nruntime 0\nport 0\ncurl 0\nmarker-identity 0\nstore 0\n';
const fullTrace = [1, 2, 3].map((iteration) => fullStatuses.trimEnd().split('\n').map((line) => `${iteration} ${line}`).join('\n')).join('\n') + '\n';
// Retain the exact pre-composition source contract independently of the checked-out shape.
const legacyPrefix = [
  'verify_active_snapshot() {',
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
const composedPrefix = [
  'verify_active_snapshot() {',
  '  local expected_sha="$1" expected_archive="$2" expected_image="$3"',
  '  reverify_compose_authority || return 1',
  '  reverify_release_store_identity || return 1',
  '  verify_active_release_files "$expected_sha" "$expected_archive" || return 1', '',
].join('\n');
const composedWrapper = [
  'verify_active_release_files() {',
  '  run_bounded "$COMMAND_SECONDS" node "$runtime_authority_tool" verify-active-release-files \\',
  '    "$app_dir" "$release_store" "$1" "$2"', '}', '',
].join('\n');
const legacyCommon = `# fixed legacy source\n${legacyPrefix}  compose_file="$app_dir/compose.staging.yml"\n  validate_staging_compose_contract "$compose_file" || return 1\n}\n`;
async function finiteChild(stdout, status = 0) {
  const child = startChild(process.execPath, ['-e',
    `process.stdout.write(${JSON.stringify(stdout)}); process.exitCode = ${status};`], {});
  await child.done;
  return child;
}

test('snapshot result accepts exactly three ordered completed file prefixes', async () => {
  const child = await finiteChild('snapshot prefix 1 10.00 10.25 0\nsnapshot prefix 2 20.00 20.50 0\nsnapshot prefix 3 30.00 30.75 0\n');
  assert.deepEqual(readSnapshotObservation(child, 'prefix', proof, prefixTrace), [250, 500, 750].map((elapsed_ms, index) => ({
    event: 'snapshot', case: 'prefix', iteration: index + 1, source: 'chain', elapsed_ms, status: 0,
    child_settled: true, state: 'verified-candidate', supervised_statuses: 'verified', supervised_calls: 6, ready_calls: 0,
  })));
});

test('snapshot results reject incomplete sequence, wrong case, malformed output and unsettled children', async () => {
  const stdout = 'snapshot prefix 1 10.00 10.25 0\nsnapshot prefix 2 20.00 20.50 0\nsnapshot prefix 3 30.00 30.75 0\n';
  const child = await finiteChild(stdout);
  for (const changed of [stdout.split('\n').slice(0, 2).join('\n') + '\n', stdout.repeat(2),
    stdout.replace('prefix 2', 'prefix 1'), stdout.replace('prefix 1', 'full 1'), stdout.trimEnd(),
    stdout.replace('10.25', '9.00'), stdout.replace('10.25', '191.00'), stdout.replace('10.25', 'Infinity'),
    stdout.replace('10.25 0', '10.25 1'), 'private'.repeat(1024)]) {
    assert.throws(() => readSnapshotObservation({ ...child, stdout: Buffer.from(changed) }, 'prefix', proof, prefixTrace));
  }
  for (const changed of [{ exited: false }, { overflow: true }, { spawnError: true }, { stderr: Buffer.from('private') }]) {
    assert.throws(() => readSnapshotObservation({ ...child, ...changed }, 'prefix', proof, prefixTrace));
  }
  assert.throws(() => readSnapshotObservation({ ...child, closed: false }, 'prefix', proof, prefixTrace), (error) => error.status === 124);
  assert.throws(() => readSnapshotObservation({ ...child, signal: 'SIGTERM' }, 'prefix', proof, prefixTrace), (error) => error.status === 143);
  for (const changed of [{ stateVerified: false }, { sourceVerified: false }, { argumentsVerified: false }, { readyCalls: 1 }]) {
    assert.throws(() => readSnapshotObservation(child, 'prefix', { ...proof, ...changed }, prefixTrace));
  }
});

test('full snapshots prove every inner completion and first-attempt readiness, including parallel pipe completions', async () => {
  const stdout = 'snapshot full 1 10.00 20.00 0\nsnapshot full 2 30.00 40.00 0\nsnapshot full 3 50.00 60.00 0\n';
  const child = await finiteChild(stdout);
  const fullProof = { ...proof, readyCalls: 3 };
  const rows = readSnapshotObservation(child, 'full', fullProof, fullTrace);
  assert.equal(rows.length, 3);
  assert.equal(rows[0].supervised_calls, 27);
  assert.equal(rows[0].ready_calls, 1);
  assert.deepEqual(readSnapshotObservation(child, 'full', fullProof, fullTrace.replace(
    '1 compose 0\n1 compose-contract 0', '1 compose-contract 0\n1 compose 0')), rows);
  for (const trace of ['', undefined, fullTrace.repeat(10), fullTrace.trimEnd(),
    fullTrace.replace('1 marker 0\n', ''), `${fullTrace}3 curl 0\n`,
    fullTrace.replace('1 marker 0\n1 pair 0', '1 pair 0\n1 marker 0'),
    fullTrace.replace('1 marker 0', '1 private 0'), fullTrace.replace('1 marker 0', '1 marker 256')]) {
    assert.throws(() => readSnapshotObservation(child, 'full', fullProof, trace));
  }
  for (const status of [23, 124]) {
    assert.throws(() => readSnapshotObservation({ ...child, status: 1, stderr: Buffer.from('private helper error') },
      'full', fullProof, fullTrace.replace('1 curl 0', `1 curl ${status}`)), (error) => error.status === status);
    const failed = await finiteChild('private invalid observation', status);
    assert.throws(() => readSnapshotObservation(failed, 'full', fullProof, ''), (error) => error.status === status);
  }
});

test('recognized inner failure survives malformed, incomplete or excessive auxiliary observations', async () => {
  const child = await finiteChild('private malformed result', 1);
  for (const status of [23, 124]) {
    for (const trace of [`1 curl ${status}\nmalformed\n`, `malformed\n1 curl ${status}\n`,
      `1 curl ${status}\n1 other 256\n`, `1 curl ${status}\npartial`,
      `1 curl ${status}\n${'x'.repeat(8192)}`, `1 curl ${status}\n${'3 store 0\n'.repeat(1024)}`]) {
      assert.throws(() => readSnapshotObservation({ ...child, stderr: Buffer.from('private reporting detail') },
        'full', { ...proof, readyCalls: 3 }, trace), (error) => error.status === status);
    }
  }
  assert.throws(() => readSnapshotObservation(child, 'full', { ...proof, readyCalls: 3 },
    '1 curl 23\nmalformed\n1 curl 124\n'), (error) => error.status === 124);
  assert.throws(() => readSnapshotObservation(child, 'full', { ...proof, readyCalls: 3 },
    `${'x'.repeat(4096)}\n1 curl 124\n`));
});

test('fixed CLI refuses every argument and requires Linux before creating state', () => {
  const script = fileURLToPath(new URL('./ci138-snapshot-timing.mjs', import.meta.url));
  for (const args of [['/tmp/private'], ['--command', 'true'], ['--env', 'PATH=/tmp'], ['owner']]) {
    const child = spawnSync(process.execPath, [script, ...args], { encoding: 'utf8', timeout: 5000 });
    assert.equal(child.status, 64);
    assert.equal(child.stderr, '');
    assert.equal(child.stdout, '{"event":"invalid-invocation","status":64}\n');
  }
  if (process.platform !== 'linux') {
    const child = spawnSync(process.execPath, [script], { encoding: 'utf8', timeout: 5000 });
    assert.equal(child.status, 69);
    assert.equal(child.stderr, '');
    assert.equal(child.stdout, '{"event":"linux-required","status":69}\n');
  }
});

test('finite deadline retains timeout until full settlement without signaling the child', async () => {
  const child = startChild(process.execPath, ['-e', 'setTimeout(() => process.exit(23), 100);'], {});
  await assert.rejects(waitForSnapshotChild(child, 5), (error) => error.status === 124);
  await child.done;
  assert.equal(child.signal, null);
  assert.equal(child.status, 23);
  assert.equal(await waitForSnapshotChild(child, 5), child);
});

test('report failure never masks original failure and all rows are bounded before output', () => {
  const broken = () => { throw new Error('private writer detail'); };
  for (const status of [1, 23, 64, 69, 124, 143]) {
    assert.equal(reportSnapshotRows(status, [{ event: 'snapshot-component-failed', status }], broken), status);
  }
  assert.equal(reportSnapshotRows(0, [{ event: 'snapshot-component-only', status: 0 }], broken), 1);
  const rows = [];
  assert.equal(reportSnapshotRows(0, [{ event: 'snapshot-component-only', status: 0 }], (row) => rows.push(row)), 0);
  assert.deepEqual(rows, [{ event: 'snapshot-component-only', status: 0 }]);
  for (const invalid of [Array(9).fill({ event: 'x' }), [{ event: 'first' }, { event: 'x'.repeat(2048) }]]) {
    assert.equal(reportSnapshotRows(0, invalid, () => assert.fail()), 1);
  }
});

test('file prefix must be the exact current production sequence ending before Compose and Docker', async () => {
  const common = legacyCommon;
  const prefix = buildSnapshotPrefix(common);
  assert.ok(prefix.startsWith('ci138_file_prefix() {\n  local expected_sha="$1"'));
  assert.ok(prefix.endsWith('  run_tree_verify "$expected_archive" "$app_dir" || return 1\n}\n'));
  assert.ok(!prefix.includes('compose_file='));
  for (const changed of [common.replace('  verify_release_pair "$expected_sha" \'active\' || return 1\n', ''),
    common.replace('  run_tree_verify "$expected_archive" "$app_dir" || return 1', '  run_tree_verify "$expected_archive" "$app_dir" || return 23'),
    common.replace('  compose_file="$app_dir/compose.staging.yml"\n  validate_staging_compose_contract',
      '  true\n  compose_file="$app_dir/compose.staging.yml"\n  validate_staging_compose_contract'),
    common.replace('verify_active_snapshot() {', 'changed_snapshot() {'), common + '\nverify_active_snapshot() {\n}\n']) {
    assert.throws(() => buildSnapshotPrefix(changed));
  }
});

test('composed prefix recognizes only its exact installed wrapper and binds actual observations to that source', async () => {
  const common = (await fs.readFile(new URL('../../../scripts/staging-release-common.sh', import.meta.url), 'utf8')).replace(/\r\n/gu, '\n');
  assert.equal(buildSnapshotPrefix(common), `${composedPrefix.replace('verify_active_snapshot()', 'ci138_file_prefix()')}}\n`);
  for (const changed of [common.replace(composedWrapper, ''), common + `\n${composedWrapper}`,
    common.replace('  verify_active_release_files "$expected_sha" "$expected_archive" || return 1', ''),
    common.replace('  verify_active_release_files "$expected_sha" "$expected_archive" || return 1',
      '  verify_active_release_files "$expected_sha" "$expected_archive" || return 23'),
    common.replace(composedWrapper, composedWrapper.replace('"$COMMAND_SECONDS"', '120')),
    common.replace(composedWrapper, composedWrapper.replace('"$1" "$2"', '"$2" "$1"')),
    common.replace('  compose_file="$app_dir/compose.staging.yml"\n  validate_staging_compose_contract',
      '  true\n  compose_file="$app_dir/compose.staging.yml"\n  validate_staging_compose_contract'),
    common.replace('verify_active_snapshot() {', 'changed_snapshot() {'), common + '\nverify_active_snapshot() {\n}\n']) {
    assert.throws(() => buildSnapshotPrefix(changed));
  }
  const composedStatuses = 'compose-authority 0\nstore 0\nactive-files 0\n';
  for (const caseName of ['prefix', 'full']) {
    const child = await finiteChild([1, 2, 3].map((iteration) =>
      `snapshot ${caseName} ${iteration} 10.00 10.25 0\n`).join(''));
    const caseProof = { ...proof, readyCalls: caseName === 'full' ? 3 : 0 };
    const oldTrace = caseName === 'full' ? fullTrace : prefixTrace;
    const statuses = caseName === 'full' ? fullStatuses.replace(prefixStatuses, composedStatuses) : composedStatuses;
    const trace = [1, 2, 3].map((iteration) => statuses.trimEnd().split('\n').map((line) => `${iteration} ${line}`).join('\n')).join('\n') + '\n';
    const rows = readSnapshotObservation(child, caseName, caseProof, trace, common);
    assert.equal(rows.length, 3);
    assert.equal(rows[0].supervised_calls, caseName === 'full' ? 24 : 3);
    assert.throws(() => readSnapshotObservation(child, caseName, caseProof, oldTrace, common));
    assert.throws(() => readSnapshotObservation(child, caseName, caseProof, trace, legacyCommon));
    for (const changed of [trace.replace('1 active-files 0\n', ''), `${trace}3 active-files 0\n`,
      trace.replace('1 store 0\n1 active-files 0', '1 active-files 0\n1 store 0'),
      trace.replace('1 active-files 0', '1 private 0'), trace.replace('1 active-files 0', '1 active-files 256'),
      trace.trimEnd(), trace.repeat(10)]) {
      assert.throws(() => readSnapshotObservation(child, caseName, caseProof, changed, common));
    }
    for (const status of [23, 124]) {
      assert.throws(() => readSnapshotObservation({ ...child, status: 1 }, caseName, caseProof,
        `1 active-files ${status}\nmalformed\n`, common), (error) => error.status === status);
    }
  }
});

test('real Bash status observer forwards exact arguments and preserves silently folded failures', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'easyboost-ci138-observer-'));
  const bash = process.platform === 'win32' ? 'C:\\Program Files\\Git\\bin\\bash.exe' : '/bin/bash';
  try {
    for (const status of [0, 1, 23, 124]) {
      await fs.writeFile(path.join(root, 'supervised-statuses'), '', { mode: 0o600 });
      const child = spawnSync(bash, ['--noprofile', '--norc', '-c', [
        'run_bounded() { printf "%s\\n" "$@" > ./arguments; /bin/bash -c \'exit "$1"\' ci138 "$CI138_FINITE_STATUS"; }',
        snapshotStatusObserver, 'iteration=1',
        'status=0; run_bounded 10 curl \'literal with spaces\' \'literal;$()\' || status="$?"',
        'exit "$status"',
      ].join('\n')], { cwd: root, env: { CI138_OBSERVATIONS: '.', CI138_FINITE_STATUS: String(status),
        PATH: process.platform === 'win32' ? process.env.PATH : '/usr/bin:/bin' }, encoding: 'utf8', timeout: 5000 });
      assert.equal(child.status, status);
      assert.equal(child.stdout, '');
      assert.equal(child.stderr, '');
      assert.equal(await fs.readFile(path.join(root, 'arguments'), 'utf8'), '10\ncurl\nliteral with spaces\nliteral;$()\n');
      assert.equal(await fs.readFile(path.join(root, 'supervised-statuses'), 'utf8'), `1 curl ${status}\n`);
    }
    await fs.writeFile(path.join(root, 'supervised-statuses'), '', { mode: 0o600 });
    const compose = spawnSync(bash, ['--noprofile', '--norc', '-c', [
      'run_bounded() { return 0; }', snapshotStatusObserver, 'iteration=1',
      'run_bounded 60 node /installed/verify-staging-compose.js /private/context',
    ].join('\n')], { cwd: root, env: { CI138_OBSERVATIONS: '.',
      PATH: process.platform === 'win32' ? process.env.PATH : '/usr/bin:/bin' }, encoding: 'utf8', timeout: 5000 });
    assert.equal(compose.status, 0);
    assert.equal(compose.stdout, '');
    assert.equal(compose.stderr, '');
    assert.equal(await fs.readFile(path.join(root, 'supervised-statuses'), 'utf8'), '1 compose-contract 0\n');
    for (const status of [0, 23, 124]) {
      await fs.writeFile(path.join(root, 'supervised-statuses'), '', { mode: 0o600 });
      const activeFiles = spawnSync(bash, ['--noprofile', '--norc', '-c', [
        'run_bounded() { printf "%s\\n" "$@" > ./arguments; /bin/bash -c \'exit "$1"\' ci138 "$CI138_FINITE_STATUS"; }',
        snapshotStatusObserver, 'iteration=1',
        'run_bounded 60 node /installed/staging-runtime-authority.js verify-active-release-files /app /store sha /archive',
      ].join('\n')], { cwd: root, env: { CI138_OBSERVATIONS: '.', CI138_FINITE_STATUS: String(status),
        PATH: process.platform === 'win32' ? process.env.PATH : '/usr/bin:/bin' }, encoding: 'utf8', timeout: 5000 });
      assert.equal(activeFiles.status, status);
      assert.equal(activeFiles.stdout, '');
      assert.equal(activeFiles.stderr, '');
      assert.equal(await fs.readFile(path.join(root, 'arguments'), 'utf8'),
        '60\nnode\n/installed/staging-runtime-authority.js\nverify-active-release-files\n/app\n/store\nsha\n/archive\n');
      assert.equal(await fs.readFile(path.join(root, 'supervised-statuses'), 'utf8'), `1 active-files ${status}\n`);
    }
  } finally {
    // Only finite settled Bash children exist in this test.
    assert.equal(path.dirname(root), os.tmpdir());
    assert.ok(path.basename(root).startsWith('easyboost-ci138-observer-'));
    await fs.rm(root, { recursive: true, force: false });
  }
});
