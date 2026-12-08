import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const execute = promisify(execFile);
const directory = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const owner = crypto.randomUUID();
const name = `aisy-writing-learning-${owner}`;
const password = crypto.randomBytes(32).toString('hex');
const image = 'postgres:16-alpine';
const reportDirectory = path.join(directory, '.scratch/aisy-learning-readiness-20261006/evidence/stage3-postgres');
const docker = (args) => execute('docker', args, { cwd: directory, timeout: 180_000, maxBuffer: 2_000_000 });
const report = { contract: 'writing-learning-real-postgres-v1', image, migrations: [], checks: [],
  status: 'running', cleanup: 'pending', providerCalls: 0 };
let created = false;
let client;

try {
  const engine = await docker(['info', '--format', '{{.ServerVersion}}']);
  report.dockerVersion = engine.stdout.trim();
  console.log('[writing-learning-postgres] container=starting');
  await docker(['run', '--detach', '--rm', '--name', name,
    '--label', `aisy.task=writing-learning`, '--label', `aisy.owner=${owner}`,
    '--publish', '127.0.0.1::5432', '--tmpfs', '/var/lib/postgresql/data:rw',
    '--env', 'POSTGRES_USER=writing_learning_test', '--env', 'POSTGRES_DB=writing_learning_test',
    '--env', `POSTGRES_PASSWORD=${password}`, image]);
  created = true;
  const portResult = await docker(['port', name, '5432/tcp']);
  const port = /^127\.0\.0\.1:(\d+)$/u.exec(portResult.stdout.trim())?.[1];
  assert.ok(port, 'The disposable database must bind only to host loopback.');
  const url = `postgresql://writing_learning_test:${password}@127.0.0.1:${port}/writing_learning_test`;
  let connected = false;
  for (let index = 0; index < 80 && !connected; index += 1) {
    client = new pg.Client({ connectionString: url, connectionTimeoutMillis: 1_000 });
    try { await client.connect(); connected = true; } catch {
      await client.end().catch(() => {});
      await new Promise((resolve) => setTimeout(resolve, 500));
    }
  }
  assert.ok(connected, 'The disposable database did not become ready.');
  report.postgresVersion = (await client.query('SHOW server_version')).rows[0].server_version;
  const migrations = (await fs.readdir(path.join(directory, 'migrations')))
    .filter((file) => /^\d+.*\.sql$/u.test(file) && (Number(file.slice(0, 3)) <= 60 || file === '064_writing_learning_sessions.sql'))
    .sort();
  for (const file of migrations) {
    await client.query('BEGIN');
    try {
      await client.query(await fs.readFile(path.join(directory, 'migrations', file), 'utf8'));
      await client.query('INSERT INTO schema_migrations(version) VALUES ($1)', [file]);
      await client.query('COMMIT');
      report.migrations.push(file);
    } catch (error) {
      await client.query('ROLLBACK');
      report.failedMigration = file;
      throw error;
    }
  }
  console.log(`[writing-learning-postgres] migrations=passed count=${report.migrations.length}`);
  await client.end();
  client = null;
  const testEnvironment = {
    PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, TEMP: process.env.TEMP, TMP: process.env.TMP,
    NODE_ENV: 'test', EASYBOOST_DISABLE_DOTENV: '1', TEST_WRITING_LEARNING_DATABASE_URL: url,
  };
  const tests = await execute(process.execPath, ['--test', 'test/writing-learning-postgres-real.test.js'], {
    cwd: directory, env: testEnvironment, timeout: 120_000, maxBuffer: 2_000_000,
  });
  await fs.mkdir(reportDirectory, { recursive: true });
  await fs.writeFile(path.join(reportDirectory, 'tests.log'), `${tests.stdout}${tests.stderr}`, 'utf8');
  const count = Number(/(?:#|ℹ) tests (\d+)/u.exec(tests.stdout)?.[1]);
  const passed = Number(/(?:#|ℹ) pass (\d+)/u.exec(tests.stdout)?.[1]);
  const failed = Number(/(?:#|ℹ) fail (\d+)/u.exec(tests.stdout)?.[1]);
  assert.ok(count > 0 && passed === count && failed === 0, 'The real repository tests did not all pass.');
  report.testCount = count; report.passed = passed; report.failed = failed;
  report.checks.push('all-main-migrations-001-060-and-064', 'real-repository-and-http-service');
  report.status = 'passed';
  console.log(`[writing-learning-postgres] tests=passed count=${count} failed=${failed}`);
} catch (error) {
  report.status = 'failed';
  report.errorCode = /^[A-Z0-9_]+$/u.test(error.code || '') ? error.code : 'VALIDATION_FAILED';
  report.errorMessage = String(error.message || '').replaceAll(password, '[test-password-redacted]')
    .replace(/postgresql:\/\/[^\s]+/gu, '[test-database-connection]');
  if (error.stdout || error.stderr) {
    await fs.mkdir(reportDirectory, { recursive: true });
    await fs.writeFile(path.join(reportDirectory, 'failure.log'), `${error.stdout || ''}${error.stderr || ''}`
      .replaceAll(password, '[test-password-redacted]').replace(/postgresql:\/\/[^\s]+/gu, '[test-database-connection]'), 'utf8');
  }
  // No connection string, container environment or generated password is logged.
  console.log(`[writing-learning-postgres] status=failed code=${report.errorCode}`);
  process.exitCode = 1;
} finally {
  if (client) await client.end().catch(() => {});
  if (created) {
    try {
      const actualOwner = await docker(['inspect', '--format', '{{index .Config.Labels "aisy.owner"}}', name]);
      assert.equal(actualOwner.stdout.trim(), owner, 'Refusing cleanup of a foreign container.');
      await docker(['rm', '--force', name]);
      report.cleanup = 'owned-container-removed';
      console.log('[writing-learning-postgres] cleanup=passed');
    } catch {
      report.cleanup = 'failed';
      process.exitCode = 1;
      console.log('[writing-learning-postgres] cleanup=failed');
    }
  } else report.cleanup = 'nothing-created';
  await fs.mkdir(reportDirectory, { recursive: true });
  await fs.writeFile(path.join(reportDirectory, 'results.json'), `${JSON.stringify(report, null, 2)}\n`, 'utf8');
}
