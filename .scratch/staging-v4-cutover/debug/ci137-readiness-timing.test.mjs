import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { startChild } from './ci126-rollback-only.mjs';
import { prepareReadinessFixture, readReadinessObservation, readinessStatusObserver, reportReadinessRows,
  waitForReadinessChild } from './ci137-readiness-timing.mjs';

const readyStatuses = 'other 0\nother 0\ncurl 0\n';
const failedStatuses = `other 0\nother 0\n${'curl 1\ninterval 0\n'.repeat(59)}curl 1\n`;

async function finiteChild(line, status) {
  const child = startChild(process.execPath, ['-e',
    `console.log(${JSON.stringify(line)}); process.exitCode = ${status};`], {});
  await child.done;
  return child;
}

test('readiness result accepts the exact completed ready-first path', async () => {
  const child = await finiteChild('readiness ready-first 10.0 10.25 0', 0);
  assert.deepEqual(readReadinessObservation(child, 'ready-first', {
    curl: 1, interval: 0, argumentsVerified: true, stateVerified: true,
  }, readyStatuses), { event: 'readiness', case: 'ready-first', source: 'chain', elapsed_ms: 250,
    status: 0, curl_calls: 1, interval_calls: 0, child_settled: true, state: 'verified-candidate',
    supervised_statuses: 'verified' });
});

test('expected failed readiness requires all observed calls, exact status and complete settlement', async () => {
  const child = await finiteChild('readiness failed-candidate 10.0 75.5 1', 1);
  const proof = { curl: 60, interval: 59, argumentsVerified: true, stateVerified: true };
  assert.deepEqual(readReadinessObservation(child, 'failed-candidate', proof, failedStatuses), {
    event: 'readiness', case: 'failed-candidate', source: 'chain', elapsed_ms: 65500,
    status: 1, curl_calls: 60, interval_calls: 59, child_settled: true, state: 'verified-candidate',
    supervised_statuses: 'verified',
  });
  for (const changed of [{ curl: 59 }, { interval: 58 }, { interval: 60 },
    { argumentsVerified: false }, { stateVerified: false }]) {
    assert.throws(() => readReadinessObservation(child, 'failed-candidate', { ...proof, ...changed }, failedStatuses));
  }
  for (const changed of [{ status: 0 }, { exited: false }, { overflow: true }, { spawnError: true },
    { stdout: Buffer.from('readiness failed-candidate 10.0 75.5 0\n') },
    { stderr: Buffer.from('private error') }]) {
    assert.throws(() => readReadinessObservation({ ...child, ...changed }, 'failed-candidate', proof, failedStatuses));
  }
  assert.throws(() => readReadinessObservation({ ...child, closed: false }, 'failed-candidate', proof, failedStatuses),
    (error) => error.status === 124);
});

test('a logged failed probe with an inner timeout cannot masquerade as expected exhausted readiness', async () => {
  const child = await finiteChild('readiness failed-candidate 10.0 75.5 1', 1);
  const proof = { curl: 60, interval: 59, argumentsVerified: true, stateVerified: true };
  const statuses = `other 0\nother 0\ncurl 124\ninterval 0\n${'curl 1\ninterval 0\n'.repeat(58)}curl 1\n`;
  assert.throws(() => readReadinessObservation(child, 'failed-candidate', proof, statuses),
    (error) => error.status === 124);
  assert.throws(() => readReadinessObservation({ ...child, stderr: Buffer.from('private helper failure') },
    'failed-candidate', proof, statuses), (error) => error.status === 124);
});

test('every supervised result must have its exact count, order and expected status', async () => {
  const child = await finiteChild('readiness failed-candidate 10.0 75.5 1', 1);
  const proof = { curl: 60, interval: 59, argumentsVerified: true, stateVerified: true };
  for (const trace of [undefined, '', failedStatuses.repeat(10), failedStatuses.trimEnd(),
    failedStatuses.replace('other 0\n', ''), `${failedStatuses}curl 1\n`,
    failedStatuses.replace('curl 1\ninterval 0', 'interval 0\ncurl 1'),
    failedStatuses.replace('curl 1', 'curl 256'), failedStatuses.replace('curl 1', 'private 1')]) {
    assert.throws(() => readReadinessObservation(child, 'failed-candidate', proof, trace));
  }
  for (const [operation, status] of [['curl', 23], ['interval', 23], ['other', 23], ['curl', 124]]) {
    const previous = operation === 'curl' ? 1 : 0;
    assert.throws(() => readReadinessObservation(child, 'failed-candidate', proof,
      failedStatuses.replace(`${operation} ${previous}`, `${operation} ${status}`)),
    (error) => error.status === status);
  }
});

test('actual Bash observer preserves delegate arguments and return values, including a silently folded timeout', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'easyboost-ci137-observer-'));
  const bash = process.platform === 'win32' ? 'C:\\Program Files\\Git\\bin\\bash.exe' : '/bin/bash';
  // This finite delegate exercises the observer interface, not production timing or supervision.
  // It records its exact arguments and invokes a real finite child with the chosen exit code.
  const delegate = [
    'run_bounded() {',
    '  printf "%s\\n" "$@" > "$BARRIER_DIR/delegate-arguments"',
    '  /bin/bash --noprofile --norc -c \'exit "$1"\' ci137-finite "$CI137_FINITE_STATUS"',
    '}',
  ].join('\n');
  const command = "run_bounded 10 curl 'literal with spaces' 'literal;$()'";
  const environment = { BARRIER_DIR: '.',
    PATH: process.platform === 'win32' ? process.env.PATH : '/usr/bin:/bin' };
  try {
    for (const status of [0, 1, 23, 124]) {
      await fs.writeFile(path.join(root, 'supervised-statuses'), '', { mode: 0o600 });
      const child = spawnSync(bash, ['--noprofile', '--norc', '-c', [
        delegate, readinessStatusObserver,
        `status=0; ${command} || status="$?"`, 'exit "$status"',
      ].join('\n')], { cwd: root, env: { ...environment, CI137_FINITE_STATUS: String(status) },
        encoding: 'utf8', timeout: 5000 });
      assert.equal(child.status, status);
      assert.equal(child.stdout, '');
      assert.equal(child.stderr, '');
      assert.equal(await fs.readFile(path.join(root, 'delegate-arguments'), 'utf8'),
        '10\ncurl\nliteral with spaces\nliteral;$()\n');
      assert.equal(await fs.readFile(path.join(root, 'supervised-statuses'), 'utf8'), `curl ${status}\n`);
    }
    await fs.writeFile(path.join(root, 'supervised-statuses'), '', { mode: 0o600 });
    const folded = spawnSync(bash, ['--noprofile', '--norc', '-c', [
      delegate, readinessStatusObserver,
      `status=0; if ${command}; then :; else status=1; fi`,
      'printf "readiness failed-candidate 10.0 75.5 %s\\n" "$status"', 'exit "$status"',
    ].join('\n')], { cwd: root, env: { ...environment, CI137_FINITE_STATUS: '124' },
      encoding: 'utf8', timeout: 5000 });
    assert.equal(folded.status, 1);
    assert.equal(folded.stderr, '');
    const observedStatuses = await fs.readFile(path.join(root, 'supervised-statuses'), 'utf8');
    assert.equal(observedStatuses, 'curl 124\n');
    const proof = { curl: 60, interval: 59, argumentsVerified: true, stateVerified: true };
    assert.throws(() => readReadinessObservation({ ...folded, closed: true, exited: true,
      stdout: Buffer.from(folded.stdout), stderr: Buffer.from(folded.stderr) }, 'failed-candidate', proof,
    observedStatuses), (error) => error.status === 124);
  } finally {
    assert.equal(path.dirname(root), os.tmpdir());
    assert.ok(path.basename(root).startsWith('easyboost-ci137-observer-'));
    await fs.rm(root, { recursive: true, force: false });
  }
});

test('readiness keeps unexpected real child failures and bounds observations', async () => {
  const child = await finiteChild('readiness failed-candidate 10.0 75.5 1', 23);
  const proof = { curl: 60, interval: 59, argumentsVerified: true, stateVerified: true };
  assert.throws(() => readReadinessObservation(child, 'failed-candidate', proof, failedStatuses), (error) => error.status === 23);
  for (const stdout of ['private payload', child.stdout.toString().repeat(100),
    'readiness failed-candidate 10.0 9.0 1\n', 'readiness failed-candidate 10.0 191.0 1\n',
    'readiness failed-candidate Infinity 12.0 1\n']) {
    assert.throws(() => readReadinessObservation({ ...child, status: 1, stdout: Buffer.from(stdout) },
      'failed-candidate', proof, failedStatuses));
  }
  assert.throws(() => readReadinessObservation({ ...child, status: 1 }, '/tmp/arbitrary', proof, failedStatuses));
  assert.throws(() => readReadinessObservation({ ...child, status: null, signal: 'SIGTERM' },
    'failed-candidate', proof, failedStatuses), (error) => error.status === 143);
});

test('fixed readiness CLI refuses caller inputs before any fixture work', () => {
  const script = fileURLToPath(new URL('./ci137-readiness-timing.mjs', import.meta.url));
  for (const args of [['/tmp/arbitrary'], ['--command', 'true'], ['--env', 'PATH=/tmp'], ['owner']]) {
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

test('report failure never masks child or timeout failure, and oversize rows fail closed', () => {
  const broken = () => { throw new Error('private writer detail'); };
  for (const status of [1, 23, 64, 69, 124, 143]) {
    assert.equal(reportReadinessRows(status, [{ event: 'readiness-component-failed', status }], broken), status);
  }
  assert.equal(reportReadinessRows(0, [{ event: 'readiness-component-only', status: 0 }], broken), 1);
  const rows = [];
  assert.equal(reportReadinessRows(0, [{ event: 'readiness-component-only', status: 0 }], (row) => rows.push(row)), 0);
  assert.deepEqual(rows, [{ event: 'readiness-component-only', status: 0 }]);
  assert.equal(reportReadinessRows(0, [{ event: 'x'.repeat(2048) }], () => assert.fail()), 1);
});

test('finite child deadline stays timeout until full settlement and does not kill the child', async () => {
  const child = startChild(process.execPath, ['-e', 'setTimeout(() => process.exit(23), 100);'], {});
  await assert.rejects(waitForReadinessChild(child, 5), (error) => error.status === 124);
  await child.done;
  assert.equal(child.closed, true);
  assert.equal(child.signal, null);
  assert.equal(child.status, 23);
  assert.equal(await waitForReadinessChild(child, 5), child);
});

test('private fake commands record actual readiness arguments while keeping immediate return behavior', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'easyboost-ci126-rollback-'));
  try {
    const fixture = await prepareReadinessFixture(root);
    const bash = process.platform === 'win32' ? 'C:\\Program Files\\Git\\bin\\bash.exe' : '/bin/bash';
    const environment = { BARRIER_DIR: 'observations-ready-first', IMAGE_STATE: 'image-state',
      PATH: process.platform === 'win32' ? process.env.PATH : '/usr/bin:/bin' };
    const run = (command, args, failure) => spawnSync(bash, [`bin/${command}`, ...args], {
      cwd: root, env: { ...environment, FAIL_CANDIDATE_READY: failure }, encoding: 'utf8', timeout: 5000,
    });
    const curlArgs = ['--connect-timeout', '3', '--max-time', '5', '-fsS', 'http://127.0.0.1:3001/health/ready'];
    for (const [failure, status] of [['0', 0], ['1', 1]]) {
      const child = run('curl', curlArgs, failure);
      assert.equal(child.status, status);
      assert.equal(child.stderr, '');
      assert.equal(child.stdout, '');
    }
    const sleep = run('sleep', ['2'], '1');
    assert.equal(sleep.status, 0);
    assert.equal(sleep.stderr, '');
    assert.equal(sleep.stdout, '');
    assert.equal(await fs.readFile(path.join(root, 'observations-ready-first', 'curl-count'), 'utf8'), '2\n');
    assert.equal(await fs.readFile(path.join(root, 'observations-ready-first', 'calls'), 'utf8'), 'curl\ncurl\ninterval\n');
    assert.equal(await fs.readFile(fixture.imageState, 'utf8'), `${fixture.factories.candidateImageId}\n`);
  } finally {
    // This finite factory test has no installed helper, live supervisor or retained session.
    assert.equal(path.dirname(root), os.tmpdir());
    assert.ok(path.basename(root).startsWith('easyboost-ci126-rollback-'));
    await fs.rm(root, { recursive: true, force: false });
  }
});
