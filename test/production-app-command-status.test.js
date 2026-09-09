import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { EventEmitter } from 'node:events';
import os from 'node:os';
import path from 'node:path';
import { PassThrough, Writable } from 'node:stream';
import test from 'node:test';

import { runDockerCommand } from '../scripts/postgres-restore.js';
import { runProductionAppLifecycle } from '../scripts/production-app-lifecycle.js';

const targetSuccess = { errorCode: null, exitCode: 0, signal: null, state: 'present' };
const appImage = `sha256:${'a'.repeat(64)}`;
const postgresImage = `sha256:${'b'.repeat(64)}`;
const appContainer = '1'.repeat(64);
const postgresContainer = '2'.repeat(64);

function commandFixture({
  close = { exitCode: null, signal: 'SIGKILL' },
  output = '',
  settledState = 'absent',
  targetStatus = () => targetSuccess,
  windows = false,
} = {}) {
  const child = new EventEmitter();
  child.stdout = new PassThrough();
  child.stderr = new PassThrough();
  child.kill = () => { throw new Error('direct child signalling escaped tree authority'); };
  let closed = false;
  const signals = [];
  const control = {
    dispose() { assert.equal(closed && settledState === 'absent', true); },
    markWrapperSpawned() {},
    observeWrapperClose() { closed = true; },
    proofState() { return { state: closed ? settledState : 'alive' }; },
    request(signal) { signals.push(signal); },
    specification: {
      controlDirectory: path.join(os.tmpdir(), 'easyboost-production-command-status'),
    },
    targetStatus,
  };
  const options = {
    capture: true,
    commandTimeoutMs: 200,
    killGraceMs: 5,
    reapTimeoutMs: 5,
    stderrDestination: new Writable({ write(chunk, encoding, callback) { callback(); } }),
    spawnProcess() {
      queueMicrotask(() => {
        child.stdout.end(output);
        child.stderr.end();
        closed = true;
        child.emit('close', close.exitCode, close.signal);
      });
      return child;
    },
    childLifecycle: windows ? {
      forceWindowsJob: true,
      platform: 'win32',
      windowsJobInvocation(command, args, cwd, settlementMilliseconds, environment) {
        return { args, command, cwd, environment, windowsJobControl: control };
      },
    } : {
      forcePosixSession: true,
      platform: 'linux',
      posixSessionControl: control,
      posixSessionInvocation(command, args, cwd, settlementMilliseconds, environment, authority) {
        assert.equal(authority, control);
        return { args, command, cwd, environment, posixSessionControl: authority };
      },
    },
  };
  return { child, control, options, signals };
}

test('production Docker runner accepts authenticated POSIX target success after wrapper SIGKILL',
  async () => {
    const fixture = commandFixture({ output: `${appImage}\n` });
    assert.equal(await runDockerCommand(['image', 'inspect', appImage], fixture.options), appImage);
    assert.deepEqual(fixture.signals, []);
  });

test('production Docker runner rejects failed or unauthenticated POSIX targets', async (t) => {
  const cases = [
    ['nonzero target', { ...targetSuccess, exitCode: 23 }, /exit code 23/u],
    ['target signal', { ...targetSuccess, exitCode: null, signal: 'SIGTERM' },
      /target failed with signal SIGTERM/u],
    ['spawn failure', { ...targetSuccess, errorCode: 'ENOENT', exitCode: null },
      /target could not start \(ENOENT\)/u],
    ['missing proof', { state: 'absent' }, /target status could not be authenticated/u],
    ['corrupt proof', { state: 'unknown', error: new Error('corrupt proof') },
      /target status could not be authenticated/u],
    ['missing exit', { ...targetSuccess, exitCode: undefined }, /target status is incomplete/u],
    ['missing spawn status', { ...targetSuccess, errorCode: undefined }, /target could not start/u],
    ['missing signal', { ...targetSuccess, signal: undefined }, /target failed with signal/u],
  ];
  for (const [label, status, expected] of cases) {
    await t.test(label, async () => {
      const fixture = commandFixture({ targetStatus: () => status });
      await assert.rejects(runDockerCommand(['image', 'inspect', appImage], fixture.options),
        expected);
      assert.deepEqual(fixture.signals, []);
    });
  }
  await t.test('status authentication throws', async () => {
    const failure = new Error('status authority rejected');
    const fixture = commandFixture({ targetStatus() { throw failure; } });
    await assert.rejects(runDockerCommand(['image', 'inspect', appImage], fixture.options),
      (error) => {
        assert.match(error.message, /target status could not be authenticated/u);
        assert.equal(error.cause, failure);
        return true;
      });
  });
  for (const close of [
    { exitCode: 125, signal: null },
    { exitCode: 0, signal: null },
    { exitCode: null, signal: 'SIGTERM' },
  ]) {
    await t.test(`unexpected wrapper close ${JSON.stringify(close)}`, async () => {
      const fixture = commandFixture({
        close,
        targetStatus() { assert.fail('unexpected wrapper close must not trust target status'); },
      });
      await assert.rejects(runDockerCommand(['image', 'inspect', appImage], fixture.options),
        /POSIX wrapper failed/u);
    });
  }
});

test('production lifecycle reaches readiness through the actual POSIX Docker runner', async () => {
  let appPresent = false;
  let releases = 0;
  let readinessChecks = 0;
  let statusChecks = 0;
  const calls = [];
  const result = await runProductionAppLifecycle({
    action: 'start',
    acquireHostLock: async () => async () => {},
    postgresExpectedImageId: postgresImage,
    productionAppImageId: appImage,
    releaseHostLock: async () => { releases += 1; },
    retainHostLock: async () => { assert.fail('successful lifecycle must release its host guard'); },
    checkReadiness: async () => {
      assert.equal(appPresent, true);
      readinessChecks += 1;
    },
    runDocker(args, options) {
      calls.push(args);
      let output;
      if (args[0] === 'image') output = args.at(-1);
      else if (args[0] === 'compose' && args.includes('ps')) {
        output = args.at(-1) === 'postgres' ? postgresContainer : appPresent ? appContainer : '';
      } else if (args[0] === 'inspect') {
        const postgres = args.at(-1) === postgresContainer;
        output = [args.at(-1), 'easyboost-production', postgres ? 'postgres' : 'app',
          'False', postgres ? postgresImage : appImage, 'true'].join('|');
      } else if (args[0] === 'compose' && args.includes('up')) {
        assert.deepEqual(args.slice(-7), ['up', '--pull', 'never', '--no-build', '--no-deps',
          '-d', 'app']);
        assert.equal(appPresent, false);
        appPresent = true;
        output = '';
      } else assert.fail(`unexpected Docker command: ${args.join(' ')}`);
      const fixture = commandFixture({
        output,
        targetStatus() { statusChecks += 1; return targetSuccess; },
      });
      return runDockerCommand(args, { ...fixture.options, ...options });
    },
  });
  assert.deepEqual(result, { action: 'start', appContainerId: appContainer });
  assert.equal(readinessChecks, 1);
  assert.equal(releases, 1);
  assert.equal(statusChecks, calls.length);
  assert.equal(calls.filter((args) => args.includes('up')).length, 1);
});

test('production lifecycle preserves its host guard when successful target settlement is unproven',
  async () => {
    let releases = 0;
    let retentions = 0;
    const fixture = commandFixture({ output: appImage, settledState: 'unknown' });
    await assert.rejects(runProductionAppLifecycle({
      action: 'stop',
      acquireHostLock: async () => async () => {},
      productionAppImageId: appImage,
      releaseHostLock: async () => { releases += 1; },
      retainHostLock: async () => { retentions += 1; },
      runDocker: (args, options) => runDockerCommand(args, { ...fixture.options, ...options }),
    }), (error) => {
      assert.equal(error.childSettlementUnproven, true);
      assert.match(error.cause.message, /left a descendant process tree/u);
      return true;
    });
    assert.deepEqual(fixture.signals, ['SIGTERM', 'SIGKILL']);
    assert.equal(releases, 0);
    assert.equal(retentions, 0);
  });

test('production Docker runner preserves Windows Job wrapper exit-code semantics', async () => {
  for (const exitCode of [0, 23, null]) {
    const fixture = commandFixture({
      close: { exitCode, signal: exitCode === null ? 'SIGKILL' : null },
      output: appImage,
      targetStatus() { assert.fail('Windows exit must not use POSIX status authority'); },
      windows: true,
    });
    const operation = runDockerCommand(['image', 'inspect', appImage], fixture.options);
    if (exitCode === 0) assert.equal(await operation, appImage);
    else await assert.rejects(operation, new RegExp(`failed with exit code ${exitCode}`, 'u'));
    assert.deepEqual(fixture.signals, []);
  }
});

test('production Docker runner clears its pending deadline after settled success and failure', () => {
  const moduleUrl = new URL('../scripts/postgres-restore.js', import.meta.url).href;
  for (const exitCode of [0, 23]) {
    const script = [
      "import { EventEmitter } from 'node:events';",
      `import { runDockerCommand } from ${JSON.stringify(moduleUrl)};`,
      'const child = new EventEmitter();',
      'try {',
      "  await runDockerCommand(['version'], {",
      "    childLifecycle: { platform: 'win32' },",
      `    spawnProcess() { queueMicrotask(() => child.emit('close', ${exitCode}, null)); return child; },`,
      '  });',
      "  process.stdout.write('success');",
      "} catch { process.stdout.write('failure'); }",
    ].join('\n');
    const result = spawnSync(process.execPath, ['--input-type=module', '--eval', script], {
      encoding: 'utf8',
      timeout: 5_000,
      windowsHide: true,
    });
    assert.equal(result.error, undefined, 'a settled Docker command must not keep its 120s timer alive');
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout, exitCode === 0 ? 'success' : 'failure');
  }
});
