import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

async function runBatchFixture() {
  const [scopeUrl, supervisorUrl, checkoutDirectory, lane] = process.argv.slice(2);
  const {
    consumePosixReleaseMaintenanceBinding,
    createPosixReleaseSessionControl,
    launchPosixReleaseMaintenanceBatch,
  } = await import(scopeUrl);
  const { runBoundedReleaseCommand } = await import(supervisorUrl);
  const { default: fixturePath } = await import('node:path');
  const launched = launchPosixReleaseMaintenanceBatch({
    checkoutDirectory,
    entrypoint: process.argv[1],
    lane,
  });
  if (launched !== null) {
    if (launched.error) throw launched.error;
    process.exitCode = launched.status ?? 1;
    return;
  }
  const binding = consumePosixReleaseMaintenanceBinding({ checkoutDirectory, lane });
  const children = [];
  for (const [name, file] of [
    ['relative scenario', 'e2e/scenario.mjs'],
    ['PWA predecessor path', fixturePath.resolve('e2e/pwa-predecessor.mjs')],
  ]) {
    const maintained = createPosixReleaseSessionControl(binding, { controlKey: name });
    const result = await runBoundedReleaseCommand(process.execPath, [file], {
      captureOutput: true,
      posixControlRoot: maintained.controlRoot,
      posixRecoveryScope: maintained.recoveryScope,
      posixSessionControl: maintained.control,
      resolveNonZeroStatus: true,
    });
    children.push({ name, status: result.status, stdout: result.stdout, stderr: result.stderr });
  }
  process.stdout.write(`${JSON.stringify({ cwd: process.cwd(), children })}\n`);
}

for (const lane of ['aisy-release-e2e', 'pwa-predecessor']) {
  test(`public ${lane} batch runs relative children and PWA paths from its checkout`, {
    skip: process.platform !== 'linux',
  }, () => {
    const temporaryDirectory = fs.realpathSync(fs.mkdtempSync(
      path.join(os.tmpdir(), 'easyboost-release-batch-cwd-'),
    ));
    try {
      const checkoutDirectory = path.join(temporaryDirectory, 'checkout');
      const checkoutAlias = path.join(temporaryDirectory, 'checkout-alias');
      const callerDirectory = path.join(temporaryDirectory, 'unrelated-caller');
      const entrypoint = path.join(temporaryDirectory, 'batch.mjs');
      fs.mkdirSync(path.join(checkoutDirectory, 'e2e'), { recursive: true });
      fs.mkdirSync(path.join(checkoutDirectory, 'dist', 'public'), { recursive: true });
      fs.mkdirSync(callerDirectory);
      fs.symlinkSync(checkoutDirectory, checkoutAlias, 'dir');
      fs.writeFileSync(path.join(checkoutDirectory, 'dist', 'public', 'marker.txt'),
        'known built checkout asset');
      const childSource = [
        "import fs from 'node:fs';",
        "const marker = fs.readFileSync('dist/public/marker.txt', 'utf8');",
        'process.stdout.write(`${JSON.stringify({ cwd: process.cwd(), marker })}\\n`);',
      ].join('\n');
      for (const name of ['scenario.mjs', 'pwa-predecessor.mjs']) {
        fs.writeFileSync(path.join(checkoutDirectory, 'e2e', name), childSource);
      }
      fs.writeFileSync(entrypoint, `await (${runBatchFixture.toString()})();\n`);
      const environment = {
        ...process.env,
        GITHUB_ACTIONS: 'true',
        GITHUB_JOB: 'release-batch-cwd',
        GITHUB_RUN_ATTEMPT: '1',
        GITHUB_RUN_ID: '373737',
        RUNNER_TEMP: temporaryDirectory,
      };
      delete environment.EASYBOOST_POSIX_RELEASE_MAINTENANCE_SCOPE;
      const result = spawnSync(process.execPath, [
        entrypoint,
        new URL('../scripts/posix-release-maintenance-scope.js', import.meta.url).href,
        new URL('../scripts/release-command-supervisor.js', import.meta.url).href,
        checkoutAlias,
        lane,
      ], {
        cwd: callerDirectory,
        encoding: 'utf8',
        env: environment,
        shell: false,
        stdio: ['ignore', 'pipe', 'pipe'],
      });
      assert.equal(result.status, 0, result.stderr);
      const report = JSON.parse(result.stdout);
      const expectedOutput = `${JSON.stringify({
        cwd: checkoutDirectory,
        marker: 'known built checkout asset',
      })}\n`;
      assert.deepEqual(report, {
        cwd: checkoutDirectory,
        children: ['relative scenario', 'PWA predecessor path'].map((name) => ({
          name, status: 0, stdout: expectedOutput, stderr: '',
        })),
      });
    } finally {
      fs.rmSync(temporaryDirectory, { force: true, recursive: true });
    }
  });
}
